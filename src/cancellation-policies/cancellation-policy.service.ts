import { randomUUID } from "node:crypto";

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectDataSource, InjectRepository } from "@nestjs/typeorm";
import { DataSource, EntityManager, Repository } from "typeorm";

import { AuditAction, AuditService } from "../audit/audit.service";
import { AuditOutcome } from "../audit/audit-event.entity";
import { canonicalizeSourceIp } from "../auth/login-rate-limit.service";
import { CancellationPolicy } from "./cancellation-policy.entity";
import {
  CANCELLATION_POLICY_CUTOFF_MAX_DAYS,
  CANCELLATION_POLICY_CUTOFF_MIN_DAYS,
  CANCELLATION_POLICY_NAME_MAX_CHARACTERS,
  CANCELLATION_POLICY_NAME_MIN_CHARACTERS,
  LateChargeType,
  isCancellationPolicyNameValid,
  isCancellationPolicyUuid,
  isLateChargeType,
  normalizeCancellationPolicyName,
  parseCutoffDays,
  parseLateChargeValue,
} from "./cancellation-policy-validation";

export interface CancellationPolicyActorContext {
  readonly actorStaffAccountId?: string | null;
  readonly actorLoginIdentifier?: string | null;
  readonly sourceIp?: string;
  readonly requestId?: string;
}

/** Safe cancellation-policy projection returned by every operation. */
export interface CancellationPolicyView {
  readonly id: string;
  readonly name: string;
  readonly cutoffDays: number;
  readonly lateChargeType: LateChargeType;
  /** Canonical exact decimal string with two fractional digits. */
  readonly lateChargeValue: string;
  readonly isDefault: boolean;
  readonly isActive: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateCancellationPolicyCommand {
  readonly name: string;
  readonly cutoffDays: number | string;
  readonly lateChargeType: LateChargeType | string;
  readonly lateChargeValue?: string;
  /** Honored only when no active default currently exists. */
  readonly isDefault?: boolean;
}

export interface UpdateCancellationPolicyCommand {
  readonly name?: string;
  readonly cutoffDays?: number | string;
  readonly lateChargeType?: LateChargeType | string;
  readonly lateChargeValue?: string;
}

export type CancellationPolicyStatus = "active" | "deactivated";

export interface CancellationPolicyFieldIssue {
  readonly field: string;
  readonly rule: string;
}

/** HTTP 400 validation failure containing only safe field-level rules. */
export class CancellationPolicyValidationError
  extends BadRequestException
{
  readonly code = "CANCELLATION_POLICY_INVALID";
  readonly issues: readonly CancellationPolicyFieldIssue[];

  constructor(issues: readonly CancellationPolicyFieldIssue[]) {
    super({
      statusCode: 400,
      code: "CANCELLATION_POLICY_INVALID",
      message: "Check the highlighted fields and try again.",
      issues,
    });
    this.name = "CancellationPolicyValidationError";
    this.issues = issues;
  }
}

/** HTTP 404 when the target policy does not exist. */
export class CancellationPolicyNotFoundError extends NotFoundException {
  readonly code = "CANCELLATION_POLICY_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "CANCELLATION_POLICY_NOT_FOUND",
      message: "The cancellation policy could not be found.",
    });
    this.name = "CancellationPolicyNotFoundError";
  }
}

/** HTTP 409 when the only active default would be deactivated. */
export class CancellationPolicyDefaultDeactivationError
  extends ConflictException
{
  readonly code = "CANCELLATION_POLICY_DEFAULT_DEACTIVATION";

  constructor() {
    super({
      statusCode: 409,
      code: "CANCELLATION_POLICY_DEFAULT_DEACTIVATION",
      message:
        "This is the only active default policy. Choose another default before deactivating it.",
    });
    this.name = "CancellationPolicyDefaultDeactivationError";
  }
}

/** HTTP 409 when an inactive policy would become the default. */
export class CancellationPolicyInactiveDefaultError
  extends ConflictException
{
  readonly code = "CANCELLATION_POLICY_INACTIVE_DEFAULT";

  constructor() {
    super({
      statusCode: 409,
      code: "CANCELLATION_POLICY_INACTIVE_DEFAULT",
      message: "Only an active cancellation policy can be the default.",
    });
    this.name = "CancellationPolicyInactiveDefaultError";
  }
}

interface ResolvedActor {
  readonly staffAccountId: string | null;
  readonly loginIdentifier: string | null;
}

const NAME_RULE =
  `must contain ${CANCELLATION_POLICY_NAME_MIN_CHARACTERS} through ${CANCELLATION_POLICY_NAME_MAX_CHARACTERS} characters after trimming`;
const CUTOFF_RULE =
  `must be a whole number from ${CANCELLATION_POLICY_CUTOFF_MIN_DAYS} through ${CANCELLATION_POLICY_CUTOFF_MAX_DAYS}`;
const TYPE_RULE = "must be none, fixed, or percent";
const FIXED_VALUE_RULE =
  "must be a decimal string from 0.00 through 9,999,999.99 with at most two fractional digits";
const PERCENT_VALUE_RULE =
  "must be a decimal string from 0.00 through 100.00 with at most two fractional digits";
const NONE_VALUE_RULE = "must be 0.00 when the late charge type is none";
const UNKNOWN_SOURCE_IP = "unknown";
const MAX_SOURCE_IP_LENGTH = 45;
const MAX_ACTOR_LOGIN_LENGTH = 254;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function resolveActor(
  context: CancellationPolicyActorContext,
): ResolvedActor {
  const staffAccountId = isNonEmptyString(context?.actorStaffAccountId)
    ? context.actorStaffAccountId.trim()
    : null;
  const loginIdentifier = isNonEmptyString(
    context?.actorLoginIdentifier,
  )
    ? context.actorLoginIdentifier.trim().slice(0, MAX_ACTOR_LOGIN_LENGTH)
    : null;

  if (staffAccountId === null && loginIdentifier === null) {
    throw new CancellationPolicyValidationError([
      { field: "actor", rule: "an authenticated actor is required" },
    ]);
  }

  return { staffAccountId, loginIdentifier };
}

function resolveSourceIp(context: CancellationPolicyActorContext): string {
  const supplied =
    typeof context?.sourceIp === "string" ? context.sourceIp : "";
  const canonical = canonicalizeSourceIp(supplied);

  return canonical.length === 0
    ? UNKNOWN_SOURCE_IP
    : canonical.slice(0, MAX_SOURCE_IP_LENGTH);
}

export function resolveCancellationPolicyId(policyId: string): string {
  if (!isCancellationPolicyUuid(policyId)) {
    throw new CancellationPolicyValidationError([
      { field: "id", rule: "must be a valid cancellation policy identifier" },
    ]);
  }

  return policyId.toLowerCase();
}

function valueRule(type: LateChargeType): string {
  if (type === "fixed") {
    return FIXED_VALUE_RULE;
  }

  if (type === "percent") {
    return PERCENT_VALUE_RULE;
  }

  return NONE_VALUE_RULE;
}

function validateLateChargeValue(
  type: LateChargeType,
  value: unknown,
  issues: CancellationPolicyFieldIssue[],
): string {
  const normalized = parseLateChargeValue(type, value);

  if (normalized === null) {
    issues.push({ field: "lateChargeValue", rule: valueRule(type) });
    return "0.00";
  }

  return normalized;
}

function toCancellationPolicyView(
  policy: CancellationPolicy,
): CancellationPolicyView {
  const type = isLateChargeType(policy.lateChargeType)
    ? policy.lateChargeType
    : "none";
  const storedValue =
    typeof policy.lateChargeValue === "string"
      ? policy.lateChargeValue
      : String(policy.lateChargeValue);

  return Object.freeze({
    id: policy.id,
    name: policy.name,
    cutoffDays: policy.cutoffDays,
    lateChargeType: type,
    lateChargeValue:
      parseLateChargeValue(type, storedValue) ?? storedValue,
    isDefault: policy.isDefault === true,
    isActive: policy.isActive === true,
    createdAt: policy.createdAt,
    updatedAt: policy.updatedAt,
  });
}

async function lockPolicyForUpdate(
  manager: EntityManager,
  policyId: string,
): Promise<CancellationPolicy | null> {
  return manager.findOne(CancellationPolicy, {
    where: { id: policyId },
    lock: { mode: "pessimistic_write" },
  });
}

/**
 * Locks active policies in a deterministic order so concurrent default
 * changes serialize before either operation decides whether a default
 * exists. Locking reads see the latest committed rows.
 */
async function lockActivePolicies(
  manager: EntityManager,
): Promise<CancellationPolicy[]> {
  return manager
    .createQueryBuilder(CancellationPolicy, "policy")
    .setLock("pessimistic_write")
    .where("policy.isActive = :isActive", { isActive: true })
    .orderBy("policy.id", "ASC")
    .getMany();
}

/**
 * Transactional Administrator cancellation-policy management.
 *
 * Every mutation and its audit event commit or roll back together. The
 * service maintains one active default: a new policy may become default only
 * when no active default exists, setDefault clears the previous default, and
 * deactivating the only active default is rejected with HTTP 409.
 */
@Injectable()
export class CancellationPolicyService {
  constructor(
    @InjectRepository(CancellationPolicy)
    private readonly policies: Repository<CancellationPolicy>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async create(
    command: CreateCancellationPolicyCommand,
    context: CancellationPolicyActorContext,
  ): Promise<CancellationPolicyView> {
    const source: Record<string, unknown> = isRecord(command)
      ? command
      : {};
    const issues: CancellationPolicyFieldIssue[] = [];

    const name = normalizeCancellationPolicyName(source.name);
    if (!isCancellationPolicyNameValid(name)) {
      issues.push({ field: "name", rule: NAME_RULE });
    }

    const cutoffDays = parseCutoffDays(source.cutoffDays);
    if (cutoffDays === null) {
      issues.push({ field: "cutoffDays", rule: CUTOFF_RULE });
    }

    let lateChargeType: LateChargeType = "none";
    if (!isLateChargeType(source.lateChargeType)) {
      issues.push({ field: "lateChargeType", rule: TYPE_RULE });
    } else {
      lateChargeType = source.lateChargeType;
    }

    const lateChargeValue = validateLateChargeValue(
      lateChargeType,
      source.lateChargeValue,
      issues,
    );

    if (issues.length > 0) {
      throw new CancellationPolicyValidationError(issues);
    }

    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);
    const now = new Date();
    const policy = new CancellationPolicy();
    policy.id = randomUUID();
    policy.name = name;
    policy.cutoffDays = cutoffDays as number;
    policy.lateChargeType = lateChargeType;
    policy.lateChargeValue = lateChargeValue;
    policy.isActive = true;
    policy.createdAt = now;
    policy.updatedAt = now;

    return this.dataSource.transaction(async (manager) => {
      const activePolicies = await lockActivePolicies(manager);
      const hasActiveDefault = activePolicies.some(
        (candidate) => candidate.isDefault,
      );

      // A new policy becomes the default only when no active default exists.
      // Otherwise exactly one active default is preserved.
      policy.isDefault = !hasActiveDefault;

      await manager.save(policy);

      await this.audit.record(
        {
          action: AuditAction.CancellationPolicyCreated,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            policyId: policy.id,
            changedFields: [
              "name",
              "cutoffDays",
              "lateChargeType",
              "lateChargeValue",
              "status",
              ...(policy.isDefault ? ["isDefault"] : []),
            ],
          },
        },
        manager,
      );

      return toCancellationPolicyView(policy);
    });
  }

  async update(
    policyId: string,
    command: UpdateCancellationPolicyCommand,
    context: CancellationPolicyActorContext,
  ): Promise<CancellationPolicyView> {
    const id = resolveCancellationPolicyId(policyId);
    const source: Record<string, unknown> = isRecord(command)
      ? command
      : {};
    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);

    return this.dataSource.transaction(async (manager) => {
      const policy = await lockPolicyForUpdate(manager, id);
      if (policy === null) {
        throw new CancellationPolicyNotFoundError();
      }

      const current = toCancellationPolicyView(policy);
      const issues: CancellationPolicyFieldIssue[] = [];

      const nextName =
        source.name !== undefined
          ? normalizeCancellationPolicyName(source.name)
          : current.name;
      if (
        source.name !== undefined &&
        !isCancellationPolicyNameValid(nextName)
      ) {
        issues.push({ field: "name", rule: NAME_RULE });
      }

      let nextCutoffDays = current.cutoffDays;
      if (source.cutoffDays !== undefined) {
        const parsed = parseCutoffDays(source.cutoffDays);
        if (parsed === null) {
          issues.push({ field: "cutoffDays", rule: CUTOFF_RULE });
        } else {
          nextCutoffDays = parsed;
        }
      }

      let nextType = current.lateChargeType;
      if (source.lateChargeType !== undefined) {
        if (!isLateChargeType(source.lateChargeType)) {
          issues.push({ field: "lateChargeType", rule: TYPE_RULE });
        } else {
          nextType = source.lateChargeType;
        }
      }

      let nextValue = current.lateChargeValue;
      if (
        source.lateChargeValue !== undefined ||
        source.lateChargeType !== undefined
      ) {
        nextValue = validateLateChargeValue(
          nextType,
          source.lateChargeValue !== undefined
            ? source.lateChargeValue
            : current.lateChargeValue,
          issues,
        );
      }

      if (issues.length > 0) {
        throw new CancellationPolicyValidationError(issues);
      }

      const changedFields: Array<
        | "name"
        | "cutoffDays"
        | "lateChargeType"
        | "lateChargeValue"
      > = [];

      if (nextName !== current.name) {
        changedFields.push("name");
      }
      if (nextCutoffDays !== current.cutoffDays) {
        changedFields.push("cutoffDays");
      }
      if (nextType !== current.lateChargeType) {
        changedFields.push("lateChargeType");
      }
      if (nextValue !== current.lateChargeValue) {
        changedFields.push("lateChargeValue");
      }

      if (changedFields.length === 0) {
        return current;
      }

      const now = new Date();
      policy.name = nextName;
      policy.cutoffDays = nextCutoffDays;
      policy.lateChargeType = nextType;
      policy.lateChargeValue = nextValue;
      policy.updatedAt = now;

      await manager.save(policy);

      await this.audit.record(
        {
          action: AuditAction.CancellationPolicyUpdated,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            policyId: policy.id,
            changedFields,
          },
        },
        manager,
      );

      return toCancellationPolicyView(policy);
    });
  }

  async setStatus(
    policyId: string,
    status: CancellationPolicyStatus | `${CancellationPolicyStatus}`,
    context: CancellationPolicyActorContext,
  ): Promise<CancellationPolicyView> {
    const id = resolveCancellationPolicyId(policyId);
    if (status !== "active" && status !== "deactivated") {
      throw new CancellationPolicyValidationError([
        { field: "status", rule: "must be active or deactivated" },
      ]);
    }

    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);

    return this.dataSource.transaction(async (manager) => {
      const policy = await lockPolicyForUpdate(manager, id);
      if (policy === null) {
        throw new CancellationPolicyNotFoundError();
      }

      const nextIsActive = status === "active";
      if (policy.isActive === nextIsActive) {
        return toCancellationPolicyView(policy);
      }

      // Every active default is the only active default, so deactivating it
      // would leave no default. The database rule is enforced here.
      if (!nextIsActive && policy.isDefault) {
        throw new CancellationPolicyDefaultDeactivationError();
      }

      const now = new Date();
      const changedFields: Array<"status" | "isDefault"> = ["status"];
      policy.isActive = nextIsActive;
      policy.updatedAt = now;

      if (nextIsActive) {
        const activePolicies = await lockActivePolicies(manager);
        const hasActiveDefault = activePolicies.some(
          (candidate) =>
            candidate.id !== policy.id && candidate.isDefault,
        );

        if (!hasActiveDefault) {
          policy.isDefault = true;
          changedFields.push("isDefault");
        }
      }

      await manager.save(policy);

      await this.audit.record(
        {
          action: nextIsActive
            ? AuditAction.CancellationPolicyReactivated
            : AuditAction.CancellationPolicyDeactivated,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            policyId: policy.id,
            changedFields,
          },
        },
        manager,
      );

      return toCancellationPolicyView(policy);
    });
  }

  async setDefault(
    policyId: string,
    context: CancellationPolicyActorContext,
  ): Promise<CancellationPolicyView> {
    const id = resolveCancellationPolicyId(policyId);
    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);

    return this.dataSource.transaction(async (manager) => {
      const policy = await lockPolicyForUpdate(manager, id);
      if (policy === null) {
        throw new CancellationPolicyNotFoundError();
      }

      if (!policy.isActive) {
        throw new CancellationPolicyInactiveDefaultError();
      }

      if (policy.isDefault) {
        return toCancellationPolicyView(policy);
      }

      await lockActivePolicies(manager);
      const now = new Date();
      const previousDefaults = await manager
        .createQueryBuilder(CancellationPolicy, "policy")
        .setLock("pessimistic_write")
        .where("policy.isDefault = :isDefault", { isDefault: true })
        .andWhere("policy.id != :policyId", { policyId: policy.id })
        .orderBy("policy.id", "ASC")
        .getMany();

      for (const previous of previousDefaults) {
        previous.isDefault = false;
        previous.updatedAt = now;
      }

      if (previousDefaults.length > 0) {
        await manager.save(previousDefaults);
      }

      policy.isDefault = true;
      policy.updatedAt = now;
      await manager.save(policy);

      await this.audit.record(
        {
          action: AuditAction.CancellationPolicyDefaultChanged,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            policyId: policy.id,
            changedFields: ["isDefault"],
          },
        },
        manager,
      );

      return toCancellationPolicyView(policy);
    });
  }

  async list(): Promise<CancellationPolicyView[]> {
    const policies = await this.policies.find({
      order: {
        isDefault: "DESC",
        isActive: "DESC",
        name: "ASC",
        id: "ASC",
      },
    });

    return policies.map((policy) => toCancellationPolicyView(policy));
  }

  async get(policyId: string): Promise<CancellationPolicyView> {
    const id = resolveCancellationPolicyId(policyId);
    const policy = await this.policies.findOne({ where: { id } });

    if (policy === null) {
      throw new CancellationPolicyNotFoundError();
    }

    return toCancellationPolicyView(policy);
  }

  /** Convenience aliases matching service naming variants. */
  async listPolicies(): Promise<CancellationPolicyView[]> {
    return this.list();
  }

  async getPolicy(policyId: string): Promise<CancellationPolicyView> {
    return this.get(policyId);
  }

  async createPolicy(
    command: CreateCancellationPolicyCommand,
    context: CancellationPolicyActorContext,
  ): Promise<CancellationPolicyView> {
    return this.create(command, context);
  }

  async updatePolicy(
    policyId: string,
    command: UpdateCancellationPolicyCommand,
    context: CancellationPolicyActorContext,
  ): Promise<CancellationPolicyView> {
    return this.update(policyId, command, context);
  }

  async setPolicyStatus(
    policyId: string,
    status: CancellationPolicyStatus | `${CancellationPolicyStatus}`,
    context: CancellationPolicyActorContext,
  ): Promise<CancellationPolicyView> {
    return this.setStatus(policyId, status, context);
  }

  async activate(
    policyId: string,
    context: CancellationPolicyActorContext,
  ): Promise<CancellationPolicyView> {
    return this.setStatus(policyId, "active", context);
  }

  async deactivate(
    policyId: string,
    context: CancellationPolicyActorContext,
  ): Promise<CancellationPolicyView> {
    return this.setStatus(policyId, "deactivated", context);
  }
}

export {
  CancellationPolicyService as CancellationPoliciesService,
};
export type { LateChargeType } from "./cancellation-policy-validation";