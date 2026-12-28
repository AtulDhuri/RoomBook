import { randomUUID } from "node:crypto";

import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectDataSource, InjectRepository } from "@nestjs/typeorm";
import { DataSource, EntityManager, Repository } from "typeorm";

import { AuditAction, AuditService } from "../audit/audit.service";
import { AuditOutcome } from "../audit/audit-event.entity";
import { canonicalizeSourceIp } from "../auth/login-rate-limit.service";
import { Guest } from "./guest.entity";
import { GuestActorContext } from "./guest.service";
import { GuestPreference } from "./guest-preference.entity";
import {
  GuestPreferenceCategory,
  isGuestPreferenceCategory,
  isGuestPreferenceDetailsValid,
  isGuestPreferenceUuid,
  normalizeGuestPreferenceDetails,
} from "./guest-preference-validation";

export type GuestPreferenceActorContext = GuestActorContext;

/** Safe Guest_Preference projection returned by every operation. */
export interface GuestPreferenceView {
  readonly id: string;
  readonly guestId: string;
  readonly category: GuestPreferenceCategory;
  readonly details: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateGuestPreferenceCommand {
  readonly category: GuestPreferenceCategory;
  readonly details: string;
}

export interface UpdateGuestPreferenceCommand {
  readonly category?: GuestPreferenceCategory;
  readonly details?: string;
}

export interface GuestPreferenceFieldIssue {
  readonly field: string;
  readonly rule: string;
}

/** HTTP 400 validation failure containing only safe field-level rules. */
export class GuestPreferenceValidationError extends BadRequestException {
  readonly code = "GUEST_PREFERENCE_INVALID";
  readonly issues: readonly GuestPreferenceFieldIssue[];

  constructor(issues: readonly GuestPreferenceFieldIssue[]) {
    super({
      statusCode: 400,
      code: "GUEST_PREFERENCE_INVALID",
      message: "Check the highlighted fields and try again.",
      issues,
    });
    this.name = "GuestPreferenceValidationError";
    this.issues = Object.freeze([...issues]);
  }
}

/** HTTP 404 when the owning Guest does not exist. */
export class GuestPreferenceGuestNotFoundError extends NotFoundException {
  readonly code = "GUEST_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "GUEST_NOT_FOUND",
      message: "The guest could not be found.",
    });
    this.name = "GuestPreferenceGuestNotFoundError";
  }
}

/** HTTP 404 when the preference is not owned by the supplied Guest. */
export class GuestPreferenceNotFoundError extends NotFoundException {
  readonly code = "GUEST_PREFERENCE_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "GUEST_PREFERENCE_NOT_FOUND",
      message: "The guest preference could not be found.",
    });
    this.name = "GuestPreferenceNotFoundError";
  }
}

interface ValidatedCreatePreference {
  readonly category: GuestPreferenceCategory;
  readonly details: string;
}

interface ValidatedUpdatePreference {
  readonly hasCategory: boolean;
  readonly category: GuestPreferenceCategory;
  readonly hasDetails: boolean;
  readonly details: string;
}

interface ResolvedActor {
  readonly staffAccountId: string | null;
  readonly loginIdentifier: string | null;
}

const CATEGORY_RULE = "must be general, dietary, room, or other";
const DETAILS_RULE =
  "must contain 1 through 1000 characters after trimming and no disallowed control characters";
const GUEST_ID_RULE = "must be a valid guest identifier";
const PREFERENCE_ID_RULE = "must be a valid preference identifier";
const UNKNOWN_SOURCE_IP = "unknown";
const MAX_SOURCE_IP_LENGTH = 45;
const MAX_ACTOR_LOGIN_LENGTH = 254;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function resolveGuestId(guestId: string): string {
  if (!isGuestPreferenceUuid(guestId)) {
    throw new GuestPreferenceValidationError([
      { field: "guestId", rule: GUEST_ID_RULE },
    ]);
  }

  return guestId.toLowerCase();
}

function resolvePreferenceId(preferenceId: string): string {
  if (!isGuestPreferenceUuid(preferenceId)) {
    throw new GuestPreferenceValidationError([
      { field: "preferenceId", rule: PREFERENCE_ID_RULE },
    ]);
  }

  return preferenceId.toLowerCase();
}

function validateCreateCommand(
  command: CreateGuestPreferenceCommand,
): ValidatedCreatePreference {
  const source: Record<string, unknown> = isRecord(command)
    ? command
    : {};
  const issues: GuestPreferenceFieldIssue[] = [];

  if (!isGuestPreferenceCategory(source.category)) {
    issues.push({ field: "category", rule: CATEGORY_RULE });
  }

  const details = normalizeGuestPreferenceDetails(source.details);
  if (!isGuestPreferenceDetailsValid(source.details)) {
    issues.push({ field: "details", rule: DETAILS_RULE });
  }

  if (issues.length > 0) {
    throw new GuestPreferenceValidationError(issues);
  }

  return {
    category: source.category as GuestPreferenceCategory,
    details,
  };
}

function validateUpdateCommand(
  command: UpdateGuestPreferenceCommand,
): ValidatedUpdatePreference {
  const source: Record<string, unknown> = isRecord(command)
    ? command
    : {};
  const issues: GuestPreferenceFieldIssue[] = [];

  const hasCategory = source.category !== undefined;
  if (hasCategory && !isGuestPreferenceCategory(source.category)) {
    issues.push({ field: "category", rule: CATEGORY_RULE });
  }

  const hasDetails = source.details !== undefined;
  if (hasDetails && !isGuestPreferenceDetailsValid(source.details)) {
    issues.push({ field: "details", rule: DETAILS_RULE });
  }

  if (!hasCategory && !hasDetails) {
    issues.push({
      field: "form",
      rule: "at least one preference field must be supplied",
    });
  }

  if (issues.length > 0) {
    throw new GuestPreferenceValidationError(issues);
  }

  return {
    hasCategory,
    category: source.category as GuestPreferenceCategory,
    hasDetails,
    details: normalizeGuestPreferenceDetails(source.details),
  };
}

function resolveActor(context: GuestPreferenceActorContext): ResolvedActor {
  const staffAccountId = isNonEmptyString(context?.actorStaffAccountId)
    ? context.actorStaffAccountId.trim()
    : null;
  const loginIdentifier = isNonEmptyString(
    context?.actorLoginIdentifier,
  )
    ? context.actorLoginIdentifier.trim().slice(0, MAX_ACTOR_LOGIN_LENGTH)
    : null;

  if (staffAccountId === null && loginIdentifier === null) {
    throw new GuestPreferenceValidationError([
      { field: "actor", rule: "an authenticated actor is required" },
    ]);
  }

  return { staffAccountId, loginIdentifier };
}

function resolveSourceIp(context: GuestPreferenceActorContext): string {
  const supplied =
    typeof context?.sourceIp === "string" ? context.sourceIp : "";
  const canonical = canonicalizeSourceIp(supplied);

  return canonical.length === 0
    ? UNKNOWN_SOURCE_IP
    : canonical.slice(0, MAX_SOURCE_IP_LENGTH);
}

function toGuestPreferenceView(
  preference: GuestPreference,
): GuestPreferenceView {
  return Object.freeze({
    id: preference.id,
    guestId: preference.guestId,
    category: preference.category,
    details: preference.details,
    createdAt: preference.createdAt,
    updatedAt: preference.updatedAt,
  });
}

async function lockGuestForUpdate(
  manager: EntityManager,
  guestId: string,
): Promise<Guest | null> {
  return manager.findOne(Guest, {
    where: { id: guestId },
    lock: { mode: "pessimistic_write" },
  });
}

async function findOwnedPreference(
  manager: EntityManager,
  guestId: string,
  preferenceId: string,
  lock: boolean,
): Promise<GuestPreference | null> {
  return manager.findOne(GuestPreference, {
    where: { id: preferenceId, guestId },
    ...(lock ? { lock: { mode: "pessimistic_write" as const } } : {}),
  });
}

/**
 * Transactional Guest_Preference CRUD for both staff roles.
 *
 * Every operation first establishes that the owning Guest exists. Reads and
 * writes resolve the preference by both identifiers, so a preference owned
 * by another Guest is never modified. Guest active status and booking
 * eligibility are deliberately left to later booking work.
 *
 * Audit metadata contains only guestId, preferenceId, and safe changed-field
 * names. Preference details text is never included.
 */
@Injectable()
export class GuestPreferenceService {
  constructor(
    @InjectRepository(Guest)
    private readonly guests: Repository<Guest>,
    @InjectRepository(GuestPreference)
    private readonly preferences: Repository<GuestPreference>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async list(guestId: string): Promise<GuestPreferenceView[]> {
    const id = resolveGuestId(guestId);
    await this.requireGuest(id);

    const preferences = await this.preferences.find({
      where: { guestId: id },
      order: { category: "ASC", createdAt: "ASC", id: "ASC" },
    });

    return preferences.map((preference) =>
      toGuestPreferenceView(preference),
    );
  }

  async get(
    guestId: string,
    preferenceId: string,
  ): Promise<GuestPreferenceView> {
    const id = resolveGuestId(guestId);
    const targetId = resolvePreferenceId(preferenceId);
    await this.requireGuest(id);

    const preference = await this.preferences.findOne({
      where: { id: targetId, guestId: id },
    });

    if (preference === null) {
      throw new GuestPreferenceNotFoundError();
    }

    return toGuestPreferenceView(preference);
  }

  async create(
    guestId: string,
    command: CreateGuestPreferenceCommand,
    context: GuestPreferenceActorContext,
  ): Promise<GuestPreferenceView> {
    const id = resolveGuestId(guestId);
    const validated = validateCreateCommand(command);
    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);
    const now = new Date();

    return this.dataSource.transaction(async (manager) => {
      const guest = await lockGuestForUpdate(manager, id);
      if (guest === null) {
        throw new GuestPreferenceGuestNotFoundError();
      }

      const preference = new GuestPreference();
      preference.id = randomUUID();
      preference.guestId = id;
      preference.category = validated.category;
      preference.details = validated.details;
      preference.createdAt = now;
      preference.updatedAt = now;

      await manager.save(preference);

      await this.audit.record(
        {
          action: AuditAction.GuestPreferenceCreated,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            guestId: id,
            preferenceId: preference.id,
            changedFields: ["category", "details"],
          },
        },
        manager,
      );

      return toGuestPreferenceView(preference);
    });
  }

  async update(
    guestId: string,
    preferenceId: string,
    command: UpdateGuestPreferenceCommand,
    context: GuestPreferenceActorContext,
  ): Promise<GuestPreferenceView> {
    const id = resolveGuestId(guestId);
    const targetId = resolvePreferenceId(preferenceId);
    const validated = validateUpdateCommand(command);
    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);

    return this.dataSource.transaction(async (manager) => {
      const guest = await lockGuestForUpdate(manager, id);
      if (guest === null) {
        throw new GuestPreferenceGuestNotFoundError();
      }

      const preference = await findOwnedPreference(
        manager,
        id,
        targetId,
        true,
      );
      if (preference === null) {
        throw new GuestPreferenceNotFoundError();
      }

      const nextCategory = validated.hasCategory
        ? validated.category
        : preference.category;
      const nextDetails = validated.hasDetails
        ? validated.details
        : preference.details;

      const changedFields: Array<"category" | "details"> = [];
      if (nextCategory !== preference.category) {
        changedFields.push("category");
      }
      if (nextDetails !== preference.details) {
        changedFields.push("details");
      }

      if (changedFields.length === 0) {
        return toGuestPreferenceView(preference);
      }

      const now = new Date();
      preference.category = nextCategory;
      preference.details = nextDetails;
      preference.updatedAt = now;

      await manager.save(preference);

      await this.audit.record(
        {
          action: AuditAction.GuestPreferenceUpdated,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            guestId: id,
            preferenceId: preference.id,
            changedFields,
          },
        },
        manager,
      );

      return toGuestPreferenceView(preference);
    });
  }

  async remove(
    guestId: string,
    preferenceId: string,
    context: GuestPreferenceActorContext,
  ): Promise<GuestPreferenceView> {
    const id = resolveGuestId(guestId);
    const targetId = resolvePreferenceId(preferenceId);
    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);

    return this.dataSource.transaction(async (manager) => {
      const guest = await lockGuestForUpdate(manager, id);
      if (guest === null) {
        throw new GuestPreferenceGuestNotFoundError();
      }

      const preference = await findOwnedPreference(
        manager,
        id,
        targetId,
        true,
      );
      if (preference === null) {
        throw new GuestPreferenceNotFoundError();
      }

      const removed = toGuestPreferenceView(preference);
      const now = new Date();

      await manager.remove(preference);

      await this.audit.record(
        {
          action: AuditAction.GuestPreferenceRemoved,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            guestId: id,
            preferenceId: targetId,
          },
        },
        manager,
      );

      return removed;
    });
  }

  private async requireGuest(guestId: string): Promise<void> {
    const guest = await this.guests.findOne({
      where: { id: guestId },
    });

    if (guest === null) {
      throw new GuestPreferenceGuestNotFoundError();
    }
  }

  /** Convenience aliases matching design/service naming variants. */
  async listPreferences(guestId: string): Promise<GuestPreferenceView[]> {
    return this.list(guestId);
  }

  async getPreference(
    guestId: string,
    preferenceId: string,
  ): Promise<GuestPreferenceView> {
    return this.get(guestId, preferenceId);
  }

  async createPreference(
    guestId: string,
    command: CreateGuestPreferenceCommand,
    context: GuestPreferenceActorContext,
  ): Promise<GuestPreferenceView> {
    return this.create(guestId, command, context);
  }

  async updatePreference(
    guestId: string,
    preferenceId: string,
    command: UpdateGuestPreferenceCommand,
    context: GuestPreferenceActorContext,
  ): Promise<GuestPreferenceView> {
    return this.update(guestId, preferenceId, command, context);
  }

  async removePreference(
    guestId: string,
    preferenceId: string,
    context: GuestPreferenceActorContext,
  ): Promise<GuestPreferenceView> {
    return this.remove(guestId, preferenceId, context);
  }
}

export { GuestPreferenceService as GuestPreferencesService };