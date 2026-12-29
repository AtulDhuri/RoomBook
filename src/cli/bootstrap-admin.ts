// Load the local .env before reading bootstrap or database configuration.
import "../config/load-env";

import { randomUUID } from "node:crypto";

import { DataSource, EntityManager } from "typeorm";

import {
  AuditAction,
  AuditCommand,
  AuditService,
  AuditWriteContext,
} from "../audit/audit.service";
import { AuditEvent, AuditOutcome } from "../audit/audit-event.entity";
import {
  PASSWORD_MAX_CODE_POINTS,
  PASSWORD_MIN_CODE_POINTS,
  PasswordService,
  isNewPasswordAllowed,
} from "../auth/password.service";
import { EnvironmentValidationError } from "../config/env.validation";
import {
  DatabaseConnectionError,
  createDataSourceFromEnvironment,
  initializeDataSource,
} from "../database/data-source";
import {
  StaffRole,
} from "../staff/staff-account.entity";
import {
  STAFF_DISPLAY_NAME_MAX_CHARACTERS,
  STAFF_LOGIN_MAX_CHARACTERS,
  STAFF_LOGIN_MIN_CHARACTERS,
  isStaffDisplayNameValid,
  isStaffLoginDisplayValid,
  isStaffLoginIdentifierValid,
  normalizeStaffDisplayName,
  normalizeStaffLoginIdentifier,
} from "../staff/staff-account-validation";
import {
  APPLICATION_BOOTSTRAP_STATE_ID,
} from "./application-bootstrap-state.entity";

/**
 * One-time initial Administrator bootstrap.
 *
 * This module is a standalone CLI process. It is never imported by the HTTP
 * module, and the bootstrap-only environment values are read only here.
 * Schema creation is exclusively the job of explicit migrations: this
 * command uses the migration-created tables and fails closed when the
 * singleton bootstrap-state row is absent.
 *
 * Concurrency: the singleton application_bootstrap_state row is locked with
 * SELECT ... FOR UPDATE before the account store is checked. A second
 * bootstrap waits for the first transaction to commit, then observes the
 * existing account (or completed marker) and makes no changes.
 */

export const BOOTSTRAP_LOGIN_SETTING = "INITIAL_ADMIN_LOGIN";
export const BOOTSTRAP_PASSWORD_SETTING = "INITIAL_ADMIN_PASSWORD";
export const BOOTSTRAP_DISPLAY_NAME_SETTING = "INITIAL_ADMIN_DISPLAY_NAME";

/**
 * Bootstrap has no HTTP peer. Audit rows still require a non-empty source
 * value, so the local operator origin is recorded as loopback.
 */
export const BOOTSTRAP_AUDIT_SOURCE_IP = "127.0.0.1";

export interface BootstrapCredentialInput {
  readonly login?: string | undefined;
  readonly password?: string | undefined;
  readonly displayName?: string | undefined;
}

export interface ValidatedBootstrapCredentials {
  /** Canonical stored identifier (NFKC, trimmed, ASCII lowercase). */
  readonly loginIdentifier: string;
  /** Trimmed original spelling retained for presentation. */
  readonly loginDisplay: string;
  readonly displayName: string;
  /** Plaintext exists only in process memory and is never persisted/logged. */
  readonly password: string;
}

export interface BootstrapCredentialIssue {
  readonly field:
    | typeof BOOTSTRAP_LOGIN_SETTING
    | typeof BOOTSTRAP_PASSWORD_SETTING
    | typeof BOOTSTRAP_DISPLAY_NAME_SETTING;
  readonly rule: string;
}

/**
 * Secret-safe bootstrap validation failure. Diagnostics contain only setting
 * names and rules, never the supplied values.
 */
export class BootstrapCredentialValidationError extends Error {
  readonly issues: readonly BootstrapCredentialIssue[];

  constructor(issues: readonly BootstrapCredentialIssue[]) {
    const detail = issues
      .map((issue) => `${issue.field}: ${issue.rule}`)
      .join("; ");

    super(`Bootstrap credentials are invalid. ${detail}`);
    this.name = "BootstrapCredentialValidationError";
    this.issues = issues;
  }
}

/** The migration-created singleton state row is missing. */
export class BootstrapStateNotInitializedError extends Error {
  constructor() {
    super(
      "Bootstrap state is not initialized. Run the Phase 1 database migration before bootstrap.",
    );
    this.name = "BootstrapStateNotInitializedError";
  }
}

export type BootstrapUnavailableReason =
  | "account_store_not_empty"
  | "already_completed";

export type BootstrapResult =
  | {
      readonly status: "created";
      readonly staffAccountId: string;
    }
  | {
      readonly status: "unavailable";
      readonly reason: BootstrapUnavailableReason;
    };

/**
 * The subset of the shared DataSource used by bootstrap. The real
 * DataSource satisfies this contract; focused in-memory doubles can supply
 * the same transaction boundary.
 */
export type BootstrapDataSource = Pick<
  DataSource,
  "transaction" | "getRepository"
>;

/** Narrow audit contract so bootstrap can be validated without a database. */
export interface BootstrapAuditRecorder {
  record(
    command: AuditCommand,
    context?: AuditWriteContext,
  ): Promise<unknown>;
}

export interface BootstrapDependencies {
  readonly passwordService?: PasswordService;
  readonly auditRecorder?: BootstrapAuditRecorder;
  readonly now?: () => Date;
}

export interface BootstrapCliIo {
  readonly stdout: (line: string) => void;
  readonly stderr: (line: string) => void;
}

const DEFAULT_CLI_IO: BootstrapCliIo = {
  stdout: (line: string) => process.stdout.write(`${line}\n`),
  stderr: (line: string) => process.stderr.write(`${line}\n`),
};

const LOGIN_RULE = `must contain ${STAFF_LOGIN_MIN_CHARACTERS} through ${STAFF_LOGIN_MAX_CHARACTERS} characters using only ASCII letters, digits, ., _, -, @, or + after normalization`;
const DISPLAY_NAME_RULE = `must contain 1 through ${STAFF_DISPLAY_NAME_MAX_CHARACTERS} non-control characters after trimming`;
const PASSWORD_RULE = `must contain between ${PASSWORD_MIN_CODE_POINTS} and ${PASSWORD_MAX_CODE_POINTS} characters and not be a common password`;

function addIssue(
  issues: BootstrapCredentialIssue[],
  field: BootstrapCredentialIssue["field"],
  rule: string,
): void {
  issues.push({ field, rule });
}

/**
 * Validates all bootstrap-only values before any database transaction.
 *
 * Returned values are the exact forms that will be persisted: the canonical
 * login identifier, the trimmed presentation login, the trimmed display
 * name, and the untouched plaintext password (process memory only).
 */
export function validateBootstrapCredentials(
  input: BootstrapCredentialInput,
): ValidatedBootstrapCredentials {
  const issues: BootstrapCredentialIssue[] = [];

  let loginIdentifier = "";
  let loginDisplay = "";
  let displayName = "";

  if (input.login === undefined) {
    addIssue(issues, BOOTSTRAP_LOGIN_SETTING, "is required");
  } else {
    loginDisplay = input.login.trim();
    loginIdentifier = normalizeStaffLoginIdentifier(input.login);

    if (
      !isStaffLoginDisplayValid(loginDisplay) ||
      !isStaffLoginIdentifierValid(loginIdentifier)
    ) {
      addIssue(issues, BOOTSTRAP_LOGIN_SETTING, LOGIN_RULE);
    }
  }

  if (input.displayName === undefined) {
    addIssue(issues, BOOTSTRAP_DISPLAY_NAME_SETTING, "is required");
  } else {
    displayName = normalizeStaffDisplayName(input.displayName);

    if (!isStaffDisplayNameValid(displayName)) {
      addIssue(issues, BOOTSTRAP_DISPLAY_NAME_SETTING, DISPLAY_NAME_RULE);
    }
  }

  if (input.password === undefined) {
    addIssue(issues, BOOTSTRAP_PASSWORD_SETTING, "is required");
  } else if (!isNewPasswordAllowed(input.password)) {
    addIssue(issues, BOOTSTRAP_PASSWORD_SETTING, PASSWORD_RULE);
  }

  if (issues.length > 0) {
    throw new BootstrapCredentialValidationError(issues);
  }

  return Object.freeze({
    loginIdentifier,
    loginDisplay,
    displayName,
    // Passwords are never trimmed or normalized.
    password: input.password as string,
  });
}

/** Reads and validates only the three bootstrap-only environment values. */
export function readBootstrapCredentials(
  env: NodeJS.ProcessEnv,
): ValidatedBootstrapCredentials {
  return validateBootstrapCredentials({
    login: env[BOOTSTRAP_LOGIN_SETTING],
    password: env[BOOTSTRAP_PASSWORD_SETTING],
    displayName: env[BOOTSTRAP_DISPLAY_NAME_SETTING],
  });
}

function affectedRowsOf(result: unknown): number | undefined {
  if (typeof result !== "object" || result === null) {
    return undefined;
  }

  const affectedRows = (result as { affectedRows?: unknown }).affectedRows;
  return typeof affectedRows === "number" ? affectedRows : undefined;
}

function createDefaultAuditRecorder(
  dataSource: BootstrapDataSource,
): BootstrapAuditRecorder {
  return new AuditService(dataSource.getRepository(AuditEvent));
}

/**
 * Creates the initial Administrator when the account store is empty.
 *
 * The caller supplies credentials that have already passed
 * validateBootstrapCredentials. Password hashing happens before the short
 * transaction so Argon2id work does not hold the bootstrap-state row lock.
 *
 * The transaction locks the singleton state row, checks for any existing
 * staff account, inserts exactly one active Admin that must change its
 * password, marks bootstrap completion, and writes the audit event. Any
 * failure rolls back all of those changes together.
 */
export async function bootstrapInitialAdmin(
  dataSource: BootstrapDataSource,
  credentials: ValidatedBootstrapCredentials,
  dependencies: BootstrapDependencies = {},
): Promise<BootstrapResult> {
  const passwordService = dependencies.passwordService ?? new PasswordService();
  const auditRecorder =
    dependencies.auditRecorder ?? createDefaultAuditRecorder(dataSource);
  const now = dependencies.now ?? (() => new Date());

  // Argon2id work stays outside the row-lock transaction.
  const passwordHash = await passwordService.hash(credentials.password);

  return dataSource.transaction(async (manager: EntityManager) => {
    const stateRows = (await manager.query(
      `SELECT id, initial_admin_completed_at
       FROM application_bootstrap_state
       WHERE id = ?
       FOR UPDATE`,
      [APPLICATION_BOOTSTRAP_STATE_ID],
    )) as Array<{
      id: number;
      initial_admin_completed_at: Date | string | null;
    }>;

    if (stateRows.length === 0) {
      throw new BootstrapStateNotInitializedError();
    }

    // Locking read: after waiting for the singleton lock, this observes the
    // latest committed account store even under REPEATABLE READ.
    const accountRows = (await manager.query(
      `SELECT id FROM staff_accounts LIMIT 1 FOR UPDATE`,
    )) as Array<{ id: string }>;

    if (accountRows.length > 0) {
      return {
        status: "unavailable",
        reason: "account_store_not_empty",
      };
    }

    if (stateRows[0].initial_admin_completed_at !== null) {
      return {
        status: "unavailable",
        reason: "already_completed",
      };
    }

    const timestamp = now();
    if (!(timestamp instanceof Date) || Number.isNaN(timestamp.getTime())) {
      throw new TypeError("A valid bootstrap timestamp is required.");
    }

    const staffAccountId = randomUUID();

    await manager.query(
      `INSERT INTO staff_accounts (
         id,
         login_identifier,
         login_display,
         display_name,
         password_hash,
         role,
         is_active,
         must_change_password,
         created_at,
         updated_at,
         password_changed_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      [
        staffAccountId,
        credentials.loginIdentifier,
        credentials.loginDisplay,
        credentials.displayName,
        passwordHash,
        StaffRole.Admin,
        true,
        true,
        timestamp,
        timestamp,
      ],
    );

    const completionResult = await manager.query(
      `UPDATE application_bootstrap_state
       SET initial_admin_completed_at = ?
       WHERE id = ? AND initial_admin_completed_at IS NULL`,
      [timestamp, APPLICATION_BOOTSTRAP_STATE_ID],
    );

    const completionRows = affectedRowsOf(completionResult);
    if (completionRows !== undefined && completionRows !== 1) {
      throw new BootstrapStateNotInitializedError();
    }

    // The audit insert shares the same transaction. If it fails, the account
    // and completion marker roll back with it.
    await auditRecorder.record(
      {
        action: AuditAction.StaffAccountCreated,
        outcome: AuditOutcome.Success,
        sourceIp: BOOTSTRAP_AUDIT_SOURCE_IP,
        actorStaffAccountId: staffAccountId,
        actorLoginIdentifier: credentials.loginIdentifier,
        occurredAt: timestamp,
        metadata: {
          changedFields: [
            "loginIdentifier",
            "displayName",
            "role",
            "status",
            "password",
            "mustChangePassword",
          ],
          newRole: StaffRole.Admin,
          newStatus: "active",
        },
      },
      manager,
    );

    return {
      status: "created",
      staffAccountId,
    };
  });
}

/**
 * Validates the bootstrap environment and runs the command against an
 * already configured data source. This is the test/operations seam for the
 * standalone process.
 */
export async function bootstrapFromEnvironment(
  dataSource: BootstrapDataSource,
  env: NodeJS.ProcessEnv = process.env,
  dependencies: BootstrapDependencies = {},
): Promise<BootstrapResult> {
  const credentials = readBootstrapCredentials(env);
  return bootstrapInitialAdmin(dataSource, credentials, dependencies);
}

function hasMysqlErrorCode(error: unknown, code: string): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  if ((error as { code?: unknown }).code === code) {
    return true;
  }

  const driverError = (error as { driverError?: unknown }).driverError;
  return (
    typeof driverError === "object" &&
    driverError !== null &&
    (driverError as { code?: unknown }).code === code
  );
}

function reportBootstrapFailure(
  error: unknown,
  io: BootstrapCliIo,
): number {
  if (error instanceof BootstrapCredentialValidationError) {
    io.stderr("Bootstrap credentials are invalid.");
    for (const issue of error.issues) {
      io.stderr(`${issue.field}: ${issue.rule}`);
    }
    return 1;
  }

  if (error instanceof EnvironmentValidationError) {
    io.stderr("Environment configuration is invalid.");
    for (const issue of error.issues) {
      io.stderr(`${issue.setting}: ${issue.rule}`);
    }
    return 1;
  }

  if (error instanceof DatabaseConnectionError) {
    io.stderr(error.message);
    return 1;
  }

  if (error instanceof BootstrapStateNotInitializedError) {
    io.stderr(error.message);
    return 1;
  }

  if (hasMysqlErrorCode(error, "ER_NO_SUCH_TABLE")) {
    io.stderr(
      "The Phase 1 database schema is not initialized. Run npm run migration:run before bootstrap.",
    );
    return 1;
  }

  // Driver errors can contain SQL, connection settings, or other values.
  // Never print an arbitrary error from the bootstrap path.
  io.stderr(
    "Administrator bootstrap failed. Any partial database changes were rolled back.",
  );
  return 1;
}

/**
 * Standalone CLI entry point. Returns a process exit code rather than
 * calling process.exit so output can flush.
 *
 * 0: initial Administrator created, or bootstrap was safely unavailable.
 * 1: invalid input, configuration, schema, connectivity, or unexpected
 *    failure. No credential value is ever printed.
 */
export async function runBootstrapAdminCli(
  env: NodeJS.ProcessEnv = process.env,
  io: BootstrapCliIo = DEFAULT_CLI_IO,
  dependencies: BootstrapDependencies = {},
): Promise<number> {
  let dataSource: DataSource | undefined;

  try {
    // Validate bootstrap-only values before connecting or opening a
    // transaction. The HTTP entry point never calls this code.
    const credentials = readBootstrapCredentials(env);

    // The same validated configuration and data-source factory used by the
    // HTTP process and migration CLI.
    dataSource = createDataSourceFromEnvironment(env);
    await initializeDataSource(dataSource);

    const result = await bootstrapInitialAdmin(
      dataSource,
      credentials,
      dependencies,
    );

    if (result.status === "created") {
      io.stdout(
        "Initial Administrator created. Sign in with the configured login and change the password when prompted.",
      );
      return 0;
    }

    if (result.reason === "already_completed") {
      io.stdout(
        "Administrator bootstrap has already been completed. No account changes were made.",
      );
      return 0;
    }

    io.stdout(
      "Administrator bootstrap is unavailable because a Staff Account already exists. No account changes were made.",
    );
    return 0;
  } catch (error) {
    return reportBootstrapFailure(error, io);
  } finally {
    if (dataSource?.isInitialized) {
      try {
        await dataSource.destroy();
      } catch {
        // Shutdown errors must not replace the safe result.
      }
    }
  }
}

if (require.main === module) {
  void runBootstrapAdminCli().then(
    (exitCode) => {
      process.exitCode = exitCode;
    },
    () => {
      process.exitCode = 1;
    },
  );
}