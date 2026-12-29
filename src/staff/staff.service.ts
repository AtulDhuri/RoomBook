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
import {
  PASSWORD_MAX_CODE_POINTS,
  PASSWORD_MIN_CODE_POINTS,
  PasswordPolicyError,
  PasswordService,
  isNewPasswordAllowed,
} from "../auth/password.service";
import { SessionService } from "../auth/session.service";
import {
  AccountStatus,
  StaffAccount,
  StaffRole,
} from "./staff-account.entity";
import {
  STAFF_DISPLAY_NAME_MAX_CHARACTERS,
  STAFF_LOGIN_MAX_CHARACTERS,
  STAFF_LOGIN_MIN_CHARACTERS,
  isStaffDisplayNameValid,
  isStaffLoginDisplayValid,
  isStaffLoginIdentifierValid,
  normalizeStaffDisplayName,
  normalizeStaffLoginIdentifier,
} from "./staff-account-validation";

/** Role values accepted by the service command boundary. */
export type StaffRoleInput = StaffRole | `${StaffRole}`;

/** Account creation input. Unknown properties are never copied to entities. */
export interface CreateStaffAccountCommand {
  readonly loginIdentifier: string;
  readonly displayName: string;
  readonly role?: StaffRoleInput;
  readonly initialPassword: string;
}

/**
 * Account edit input. Login identifiers and password hashes are deliberately
 * absent: Phase 1 edits only display name, role, and account status.
 */
export interface UpdateStaffAccountCommand {
  readonly displayName?: string;
  readonly role?: StaffRoleInput;
  readonly status?: AccountStatus;
  /**
   * Explicit confirmation for deactivation, demotion, or password reset.
   * Confirmation is intentionally separate from the allowlisted entity
   * fields and is accepted only when it is the boolean true.
   */
  readonly confirmed?: boolean;
}

/** Administrator-initiated initial-password reset input. */
export interface ResetStaffPasswordCommand {
  readonly newPassword?: string;
  /** Alias used by the staff edit form's "set initial password" action. */
  readonly initialPassword?: string;
  /** Alias accepted by service-level callers. */
  readonly password?: string;
  readonly confirmed?: boolean;
}

/**
 * Actor and request metadata required for security audit attribution.
 * `actorId` and `actorAccountId` are accepted as compatibility aliases for
 * callers that use the shorter names.
 */
export interface StaffAccountActorContext {
  readonly actorStaffAccountId?: string | null;
  readonly actorId?: string | null;
  readonly actorAccountId?: string | null;
  readonly actorLoginIdentifier?: string | null;
  readonly sourceIp?: string;
  readonly requestId?: string;
}

export interface StaffMutationOptions {
  readonly confirmed?: boolean;
}

/** Safe account projection returned by every staff mutation. */
export interface StaffAccountView {
  readonly id: string;
  readonly loginIdentifier: string;
  readonly loginDisplay: string;
  readonly displayName: string;
  readonly role: StaffRole;
  readonly status: AccountStatus;
  readonly isActive: boolean;
  readonly mustChangePassword: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly passwordChangedAt: Date | null;
}

export type StaffAccountField =
  | "loginIdentifier"
  | "displayName"
  | "role"
  | "status"
  | "password"
  | "accountId"
  | "actor";

export interface StaffAccountFieldIssue {
  readonly field: StaffAccountField;
  readonly rule: string;
}

/** HTTP 400 validation failure containing only safe field-level rules. */
export class StaffAccountValidationError extends BadRequestException {
  readonly code = "STAFF_ACCOUNT_INVALID";
  readonly issues: readonly StaffAccountFieldIssue[];

  constructor(issues: readonly StaffAccountFieldIssue[]) {
    super({
      statusCode: 400,
      code: "STAFF_ACCOUNT_INVALID",
      message: "Check the highlighted fields and try again.",
      issues,
    });
    this.name = "StaffAccountValidationError";
    this.issues = issues;
  }
}

/** HTTP 409 duplicate canonical login identifier. */
export class DuplicateStaffLoginError extends ConflictException {
  readonly code = "STAFF_LOGIN_DUPLICATE";

  constructor() {
    super({
      statusCode: 409,
      code: "STAFF_LOGIN_DUPLICATE",
      message: "An account with that login identifier already exists.",
    });
    this.name = "DuplicateStaffLoginError";
  }
}

/** HTTP 409 protection for the final active Administrator. */
export class LastActiveAdministratorError extends ConflictException {
  readonly code = "LAST_ACTIVE_ADMINISTRATOR";

  constructor() {
    super({
      statusCode: 409,
      code: "LAST_ACTIVE_ADMINISTRATOR",
      message: "At least one active Administrator must remain.",
    });
    this.name = "LastActiveAdministratorError";
  }
}

/** HTTP 404 when the target account does not exist. */
export class StaffAccountNotFoundError extends NotFoundException {
  readonly code = "STAFF_ACCOUNT_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "STAFF_ACCOUNT_NOT_FOUND",
      message: "The staff account could not be found.",
    });
    this.name = "StaffAccountNotFoundError";
  }
}

export type StaffConfirmationAction =
  | "deactivation"
  | "demotion"
  | "password_reset";

/**
 * Raised before any mutation when a disruptive action lacks explicit
 * confirmation. The controller maps this to the confirmation page; a
 * cancelled request simply never invokes the mutating method.
 */
export class StaffAccountConfirmationRequiredError extends Error {
  readonly code = "STAFF_CONFIRMATION_REQUIRED";
  readonly accountId: string;
  readonly actions: readonly StaffConfirmationAction[];

  constructor(
    accountId: string,
    actions: readonly StaffConfirmationAction[],
  ) {
    super("Confirmation is required before changing this account.");
    this.name = "StaffAccountConfirmationRequiredError";
    this.accountId = accountId;
    this.actions = actions;
  }
}

interface ValidatedCreateCommand {
  readonly loginIdentifier: string;
  readonly loginDisplay: string;
  readonly displayName: string;
  readonly role: StaffRole;
  readonly initialPassword: string;
}

interface ValidatedUpdateCommand {
  readonly hasDisplayName: boolean;
  readonly displayName: string;
  readonly hasRole: boolean;
  readonly role: StaffRole;
  readonly hasStatus: boolean;
  readonly status: AccountStatus;
  readonly confirmed: boolean;
}

interface ResolvedActor {
  readonly staffAccountId: string | null;
  readonly loginIdentifier: string | null;
}

const LOGIN_RULE =
  `must contain ${STAFF_LOGIN_MIN_CHARACTERS} through ${STAFF_LOGIN_MAX_CHARACTERS} characters using only ASCII letters, digits, ., _, -, @, or + after normalization`;
const DISPLAY_NAME_RULE =
  `must contain 1 through ${STAFF_DISPLAY_NAME_MAX_CHARACTERS} non-control characters after trimming`;
const ROLE_RULE = "must be Admin or Staff";
const STATUS_RULE = "must be active or deactivated";
const PASSWORD_RULE =
  `must contain between ${PASSWORD_MIN_CODE_POINTS} and ${PASSWORD_MAX_CODE_POINTS} characters and not be a common password`;
const UNKNOWN_SOURCE_IP = "unknown";
const MAX_SOURCE_IP_LENGTH = 45;
const MAX_ACTOR_LOGIN_LENGTH = 254;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function parseRole(value: unknown): StaffRole | null {
  if (value === StaffRole.Admin || value === "Admin") {
    return StaffRole.Admin;
  }
  if (value === StaffRole.Staff || value === "Staff") {
    return StaffRole.Staff;
  }
  return null;
}

function parseStatus(value: unknown): AccountStatus | null {
  if (value === "active") {
    return "active";
  }
  if (value === "deactivated") {
    return "deactivated";
  }
  return null;
}

function accountStatus(isActive: boolean): AccountStatus {
  return isActive ? "active" : "deactivated";
}

function toStaffAccountView(account: StaffAccount): StaffAccountView {
  return Object.freeze({
    id: account.id,
    loginIdentifier: account.loginIdentifier,
    loginDisplay: account.loginDisplay,
    displayName: account.displayName,
    role: account.role,
    status: accountStatus(account.isActive),
    isActive: account.isActive,
    mustChangePassword: account.mustChangePassword,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
    passwordChangedAt: account.passwordChangedAt,
  });
}

function validateCreateCommand(
  command: CreateStaffAccountCommand,
): ValidatedCreateCommand {
  const issues: StaffAccountFieldIssue[] = [];
  const source: Record<string, unknown> = isRecord(command)
    ? command
    : {};

  const rawLogin = source.loginIdentifier;
  const loginDisplay =
    typeof rawLogin === "string" ? rawLogin.trim() : "";
  const loginIdentifier =
    typeof rawLogin === "string"
      ? normalizeStaffLoginIdentifier(rawLogin)
      : "";

  if (
    !isStaffLoginDisplayValid(loginDisplay) ||
    !isStaffLoginIdentifierValid(loginIdentifier)
  ) {
    issues.push({ field: "loginIdentifier", rule: LOGIN_RULE });
  }

  const displayName = normalizeStaffDisplayName(source.displayName);
  if (!isStaffDisplayNameValid(displayName)) {
    issues.push({ field: "displayName", rule: DISPLAY_NAME_RULE });
  }

  let role = StaffRole.Staff;
  if (source.role !== undefined) {
    const parsed = parseRole(source.role);
    if (parsed === null) {
      issues.push({ field: "role", rule: ROLE_RULE });
    } else {
      role = parsed;
    }
  }

  const initialPassword = source.initialPassword;
  if (
    typeof initialPassword !== "string" ||
    !isNewPasswordAllowed(initialPassword)
  ) {
    issues.push({ field: "password", rule: PASSWORD_RULE });
  }

  if (issues.length > 0) {
    throw new StaffAccountValidationError(issues);
  }

  return {
    loginIdentifier,
    loginDisplay,
    displayName,
    role,
    initialPassword: initialPassword as string,
  };
}

function validateUpdateCommand(
  command: UpdateStaffAccountCommand,
): ValidatedUpdateCommand {
  const issues: StaffAccountFieldIssue[] = [];
  const source: Record<string, unknown> = isRecord(command)
    ? command
    : {};

  const hasDisplayName = source.displayName !== undefined;
  const displayName = hasDisplayName
    ? normalizeStaffDisplayName(source.displayName)
    : "";

  if (hasDisplayName && !isStaffDisplayNameValid(displayName)) {
    issues.push({ field: "displayName", rule: DISPLAY_NAME_RULE });
  }

  const hasRole = source.role !== undefined;
  const parsedRole = hasRole ? parseRole(source.role) : null;
  if (hasRole && parsedRole === null) {
    issues.push({ field: "role", rule: ROLE_RULE });
  }

  const hasStatus = source.status !== undefined;
  const parsedStatus = hasStatus ? parseStatus(source.status) : null;
  if (hasStatus && parsedStatus === null) {
    issues.push({ field: "status", rule: STATUS_RULE });
  }

  if (issues.length > 0) {
    throw new StaffAccountValidationError(issues);
  }

  return {
    hasDisplayName,
    displayName,
    hasRole,
    role: parsedRole ?? StaffRole.Staff,
    hasStatus,
    status: parsedStatus ?? "active",
    confirmed: source.confirmed === true,
  };
}

function resolveActor(context: StaffAccountActorContext): ResolvedActor {
  const suppliedId =
    context?.actorStaffAccountId ??
    context?.actorId ??
    context?.actorAccountId;
  const staffAccountId = isNonEmptyString(suppliedId)
    ? suppliedId.trim()
    : null;

  const rawLogin = context?.actorLoginIdentifier;
  const loginIdentifier = isNonEmptyString(rawLogin)
    ? rawLogin.trim().slice(0, MAX_ACTOR_LOGIN_LENGTH)
    : null;

  if (staffAccountId === null && loginIdentifier === null) {
    throw new StaffAccountValidationError([
      {
        field: "actor",
        rule: "an authenticated actor is required",
      },
    ]);
  }

  return { staffAccountId, loginIdentifier };
}

function resolveSourceIp(context: StaffAccountActorContext): string {
  const supplied =
    typeof context?.sourceIp === "string" ? context.sourceIp : "";
  const canonical = canonicalizeSourceIp(supplied);

  if (canonical.length === 0) {
    return UNKNOWN_SOURCE_IP;
  }

  return canonical.slice(0, MAX_SOURCE_IP_LENGTH);
}

function resolveAccountId(accountId: string): string {
  if (!isNonEmptyString(accountId)) {
    throw new StaffAccountValidationError([
      { field: "accountId", rule: "is required" },
    ]);
  }

  return accountId.trim();
}

function isConfirmed(
  commandConfirmed: boolean,
  options?: StaffMutationOptions,
): boolean {
  return commandConfirmed || options?.confirmed === true;
}

function assertConfirmed(
  accountId: string,
  actions: readonly StaffConfirmationAction[],
  confirmed: boolean,
): void {
  if (actions.length > 0 && !confirmed) {
    throw new StaffAccountConfirmationRequiredError(accountId, actions);
  }
}

function isDuplicateLoginViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const candidate = error as {
    code?: unknown;
    errno?: unknown;
    sqlState?: unknown;
    message?: unknown;
    driverError?: unknown;
  };

  if (
    candidate.code === "ER_DUP_ENTRY" ||
    candidate.errno === 1062 ||
    candidate.sqlState === "23000"
  ) {
    return true;
  }

  if (typeof candidate.message === "string") {
    const message = candidate.message.toLowerCase();
    if (
      message.includes("uq_staff_accounts_login_identifier") ||
      message.includes("staff_accounts.login_identifier")
    ) {
      return true;
    }
  }

  return (
    candidate.driverError !== error &&
    isDuplicateLoginViolation(candidate.driverError)
  );
}

function mapPasswordFailure(error: unknown): never {
  if (error instanceof PasswordPolicyError) {
    throw new StaffAccountValidationError([
      { field: "password", rule: PASSWORD_RULE },
    ]);
  }

  throw error;
}

async function lockAccountForUpdate(
  manager: EntityManager,
  accountId: string,
): Promise<StaffAccount | null> {
  return manager.findOne(StaffAccount, {
    where: { id: accountId },
    lock: { mode: "pessimistic_write" },
  });
}

/**
 * Locks every currently active Admin row in primary-key order. All role or
 * status mutations use the same order, so two concurrent demotions or
 * deactivations cannot both observe the same pair of active Administrators.
 */
async function lockActiveAdministrators(
  manager: EntityManager,
): Promise<StaffAccount[]> {
  return manager.find(StaffAccount, {
    where: { role: StaffRole.Admin, isActive: true },
    order: { id: "ASC" },
    lock: { mode: "pessimistic_write" },
  });
}

function removesActiveAdministrator(
  target: StaffAccount,
  nextRole: StaffRole,
  nextIsActive: boolean,
): boolean {
  return (
    target.role === StaffRole.Admin &&
    target.isActive === true &&
    (nextRole !== StaffRole.Admin || nextIsActive !== true)
  );
}

/**
 * Transactional staff-account administration.
 *
 * The service never copies arbitrary command properties onto entities.
 * Password hashing happens before the short write transaction, and every
 * account mutation, its session revocation, and its audit rows commit or roll
 * back together.
 */
@Injectable()
export class StaffAccountService {
  constructor(
    @InjectRepository(StaffAccount)
    private readonly staffAccounts: Repository<StaffAccount>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Creates an active account with the requested role (Staff by default),
   * a canonical unique login identifier, and a required password change.
   */
  async createAccount(
    command: CreateStaffAccountCommand,
    context: StaffAccountActorContext,
  ): Promise<StaffAccountView> {
    const validated = validateCreateCommand(command);
    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);

    // Argon2id work stays outside the short database transaction.
    let passwordHash: string;
    try {
      passwordHash = await this.passwords.hash(validated.initialPassword);
    } catch (error) {
      mapPasswordFailure(error);
    }

    const accountId = randomUUID();
    const now = new Date();

    try {
      return await this.dataSource.transaction(async (manager) => {
        const duplicate = await manager.findOne(StaffAccount, {
          where: { loginIdentifier: validated.loginIdentifier },
        });

        if (duplicate !== null) {
          throw new DuplicateStaffLoginError();
        }

        const account = new StaffAccount();
        account.id = accountId;
        account.loginIdentifier = validated.loginIdentifier;
        account.loginDisplay = validated.loginDisplay;
        account.displayName = validated.displayName;
        account.passwordHash = passwordHash;
        account.role = validated.role;
        account.isActive = true;
        account.mustChangePassword = true;
        account.createdAt = now;
        account.updatedAt = now;
        account.passwordChangedAt = null;

        await manager.save(account);

        await this.audit.record(
          {
            action: AuditAction.StaffAccountCreated,
            outcome: AuditOutcome.Success,
            sourceIp,
            actorStaffAccountId: actor.staffAccountId,
            actorLoginIdentifier: actor.loginIdentifier,
            occurredAt: now,
            metadata: {
              changedFields: [
                "loginIdentifier",
                "displayName",
                "role",
                "status",
                "password",
                "mustChangePassword",
              ],
              newRole: account.role,
              newStatus: "active",
            },
          },
          manager,
        );

        return toStaffAccountView(account);
      });
    } catch (error) {
      if (
        error instanceof DuplicateStaffLoginError ||
        !isDuplicateLoginViolation(error)
      ) {
        throw error;
      }

      // The unique index remains the atomic authority when two concurrent
      // creates pass the preliminary lookup.
      throw new DuplicateStaffLoginError();
    }
  }

  /**
   * Updates only display name, role, and/or status. Role and status changes
   * lock active Admin rows in a consistent order, enforce the last-active-
   * Administrator rule, and revoke affected sessions before commit.
   */
  async updateAccount(
    accountId: string,
    command: UpdateStaffAccountCommand,
    context: StaffAccountActorContext,
    options: StaffMutationOptions = {},
  ): Promise<StaffAccountView> {
    const id = resolveAccountId(accountId);
    const validated = validateUpdateCommand(command);
    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);
    const confirmed = isConfirmed(validated.confirmed, options);

    return this.dataSource.transaction(async (manager) => {
      let activeAdmins: StaffAccount[] = [];
      let target: StaffAccount | null;

      if (validated.hasRole || validated.hasStatus) {
        activeAdmins = await lockActiveAdministrators(manager);
        target =
          activeAdmins.find((account) => account.id === id) ??
          (await lockAccountForUpdate(manager, id));
      } else {
        target = await lockAccountForUpdate(manager, id);
      }

      if (target === null) {
        throw new StaffAccountNotFoundError();
      }

      const previousRole = target.role;
      const previousIsActive = target.isActive;
      const nextDisplayName = validated.hasDisplayName
        ? validated.displayName
        : target.displayName;
      const nextRole = validated.hasRole ? validated.role : target.role;
      const nextIsActive = validated.hasStatus
        ? validated.status === "active"
        : target.isActive;

      const displayNameChanged =
        validated.hasDisplayName && nextDisplayName !== target.displayName;
      const roleChanged = nextRole !== previousRole;
      const statusChanged = nextIsActive !== previousIsActive;
      const confirmationActions: StaffConfirmationAction[] = [
        ...(previousRole === StaffRole.Admin &&
        nextRole === StaffRole.Staff
          ? (["demotion"] as const)
          : []),
        ...(previousIsActive && !nextIsActive
          ? (["deactivation"] as const)
          : []),
      ];

      // Re-evaluate against locked state: an unconfirmed or cancelled
      // request can never slip through a concurrent account change.
      assertConfirmed(id, confirmationActions, confirmed);

      if (removesActiveAdministrator(target, nextRole, nextIsActive)) {
        const otherActiveAdmins = activeAdmins.filter(
          (account) => account.id !== target.id,
        );

        if (otherActiveAdmins.length === 0) {
          throw new LastActiveAdministratorError();
        }
      }

      if (!displayNameChanged && !roleChanged && !statusChanged) {
        return toStaffAccountView(target);
      }

      const now = new Date();
      target.displayName = nextDisplayName;
      target.role = nextRole;
      target.isActive = nextIsActive;
      target.updatedAt = now;

      await manager.save(target);

      if (roleChanged || (statusChanged && !nextIsActive)) {
        const revocationReasons: string[] = [];
        if (roleChanged) {
          revocationReasons.push("role_changed");
        }
        if (statusChanged && !nextIsActive) {
          revocationReasons.push("account_deactivated");
        }

        await this.sessions.revokeAllForAccount(
          target.id,
          revocationReasons.join("_"),
          manager,
        );
      }

      if (displayNameChanged) {
        await this.audit.record(
          {
            action: AuditAction.StaffAccountUpdated,
            outcome: AuditOutcome.Success,
            sourceIp,
            actorStaffAccountId: actor.staffAccountId,
            actorLoginIdentifier: actor.loginIdentifier,
            occurredAt: now,
            metadata: { changedFields: ["displayName"] },
          },
          manager,
        );
      }

      if (roleChanged) {
        await this.audit.record(
          {
            action: AuditAction.StaffAccountRoleChanged,
            outcome: AuditOutcome.Success,
            sourceIp,
            actorStaffAccountId: actor.staffAccountId,
            actorLoginIdentifier: actor.loginIdentifier,
            occurredAt: now,
            metadata: {
              changedFields: ["role"],
              previousRole,
              newRole: nextRole,
            },
          },
          manager,
        );
      }

      if (statusChanged) {
        await this.audit.record(
          {
            action: nextIsActive
              ? AuditAction.StaffAccountActivated
              : AuditAction.StaffAccountDeactivated,
            outcome: AuditOutcome.Success,
            sourceIp,
            actorStaffAccountId: actor.staffAccountId,
            actorLoginIdentifier: actor.loginIdentifier,
            occurredAt: now,
            metadata: {
              changedFields: ["status"],
              previousStatus: accountStatus(previousIsActive),
              newStatus: accountStatus(nextIsActive),
            },
          },
          manager,
        );
      }

      return toStaffAccountView(target);
    });
  }

  /**
   * Sets a new initial password, requires a password change, revokes every
   * target session, and records only safe changed field names.
   */
  async resetInitialPassword(
    accountId: string,
    command: ResetStaffPasswordCommand,
    context: StaffAccountActorContext,
    options: StaffMutationOptions = {},
  ): Promise<StaffAccountView> {
    const id = resolveAccountId(accountId);
    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);
    const source: Record<string, unknown> = isRecord(command)
      ? command
      : {};
    const newPassword =
      source.newPassword !== undefined
        ? source.newPassword
        : source.initialPassword !== undefined
          ? source.initialPassword
          : source.password;
    const confirmed = isConfirmed(source.confirmed === true, options);

    if (
      typeof newPassword !== "string" ||
      !isNewPasswordAllowed(newPassword)
    ) {
      throw new StaffAccountValidationError([
        { field: "password", rule: PASSWORD_RULE },
      ]);
    }

    assertConfirmed(id, ["password_reset"], confirmed);

    // Hash before opening the transaction so Argon2id does not hold the
    // account row lock.
    let passwordHash: string;
    try {
      passwordHash = await this.passwords.hash(newPassword);
    } catch (error) {
      mapPasswordFailure(error);
    }

    return this.dataSource.transaction(async (manager) => {
      const target = await lockAccountForUpdate(manager, id);

      if (target === null) {
        throw new StaffAccountNotFoundError();
      }

      const now = new Date();
      target.passwordHash = passwordHash;
      target.mustChangePassword = true;
      target.passwordChangedAt = now;
      target.updatedAt = now;

      await manager.save(target);

      await this.sessions.revokeAllForAccount(
        target.id,
        "administrator_password_reset",
        manager,
      );

      await this.audit.record(
        {
          action: AuditAction.StaffAccountPasswordReset,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            changedFields: ["password", "mustChangePassword"],
          },
        },
        manager,
      );

      return toStaffAccountView(target);
    });
  }

  /**
   * Returns the safe account projection used by the Administrator list page.
   * Reads never expose password hashes or other persistence-only fields.
   */
  async listAccounts(): Promise<StaffAccountView[]> {
    const accounts = await this.staffAccounts.find({
      order: { displayName: "ASC", id: "ASC" },
    });

    return accounts.map((account) => toStaffAccountView(account));
  }

  /**
   * Loads one safe account projection for the edit and confirmation views.
   */
  async getAccount(accountId: string): Promise<StaffAccountView> {
    const id = resolveAccountId(accountId);
    const account = await this.staffAccounts.findOne({
      where: { id },
    });

    if (account === null) {
      throw new StaffAccountNotFoundError();
    }

    return toStaffAccountView(account);
  }

  /** Alias used by callers that name the operation as a password reset. */
  async resetPassword(
    accountId: string,
    command: ResetStaffPasswordCommand,
    context: StaffAccountActorContext,
    options: StaffMutationOptions = {},
  ): Promise<StaffAccountView> {
    return this.resetInitialPassword(accountId, command, context, options);
  }

  /** Convenience aliases matching the design's StaffAccountService name. */
  async create(
    command: CreateStaffAccountCommand,
    context: StaffAccountActorContext,
  ): Promise<StaffAccountView> {
    return this.createAccount(command, context);
  }

  async createStaffAccount(
    command: CreateStaffAccountCommand,
    context: StaffAccountActorContext,
  ): Promise<StaffAccountView> {
    return this.createAccount(command, context);
  }

  async update(
    accountId: string,
    command: UpdateStaffAccountCommand,
    context: StaffAccountActorContext,
    options: StaffMutationOptions = {},
  ): Promise<StaffAccountView> {
    return this.updateAccount(accountId, command, context, options);
  }

  async updateStaffAccount(
    accountId: string,
    command: UpdateStaffAccountCommand,
    context: StaffAccountActorContext,
    options: StaffMutationOptions = {},
  ): Promise<StaffAccountView> {
    return this.updateAccount(accountId, command, context, options);
  }
}

export { StaffAccountService as StaffService };
export {
  DuplicateStaffLoginError as DuplicateLoginIdentifierError,
  LastActiveAdministratorError as LastActiveAdminError,
};
export type { AccountStatus } from "./staff-account.entity";
export {
  ACCOUNT_STATUSES,
  STAFF_ROLES,
  StaffRole,
} from "./staff-account.entity";