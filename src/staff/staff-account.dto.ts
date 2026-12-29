import { BadRequestException } from "@nestjs/common";

import {
  PASSWORD_MAX_CODE_POINTS,
  PASSWORD_MIN_CODE_POINTS,
  isNewPasswordAllowed,
} from "../auth/password.service";
import {
  ACCOUNT_STATUSES,
  AccountStatus,
  STAFF_ROLES,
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

/**
 * Explicit action intents accepted by the staff-account forms.
 *
 * An unconfirmed disruptive intent only renders the confirmation step. The
 * matching confirmed intent is the only intent that may reach a mutation.
 * There is deliberately no boolean "confirmed" form field: a browser cannot
 * turn an unconfirmed intent into an executable one by adding a value.
 */
export const STAFF_ACCOUNT_ACTIONS = Object.freeze({
  Create: "create",
  Save: "save",
  Activate: "activate",
  Deactivate: "deactivate",
  ConfirmDeactivation: "confirm-deactivation",
  Demote: "demote",
  ConfirmDemotion: "confirm-demotion",
  ConfirmUpdate: "confirm-update",
  ResetPassword: "reset-password",
  ConfirmPasswordReset: "confirm-password-reset",
  Cancel: "cancel",
} as const);

export type StaffAccountAction =
  (typeof STAFF_ACCOUNT_ACTIONS)[keyof typeof STAFF_ACCOUNT_ACTIONS];

export type StaffCreateIntent = typeof STAFF_ACCOUNT_ACTIONS.Create;

export type StaffUpdateIntent =
  | typeof STAFF_ACCOUNT_ACTIONS.Save
  | typeof STAFF_ACCOUNT_ACTIONS.Activate
  | typeof STAFF_ACCOUNT_ACTIONS.Deactivate
  | typeof STAFF_ACCOUNT_ACTIONS.ConfirmDeactivation
  | typeof STAFF_ACCOUNT_ACTIONS.Demote
  | typeof STAFF_ACCOUNT_ACTIONS.ConfirmDemotion
  | typeof STAFF_ACCOUNT_ACTIONS.ConfirmUpdate
  | typeof STAFF_ACCOUNT_ACTIONS.Cancel;

export type StaffPasswordResetIntent =
  | typeof STAFF_ACCOUNT_ACTIONS.ResetPassword
  | typeof STAFF_ACCOUNT_ACTIONS.ConfirmPasswordReset
  | typeof STAFF_ACCOUNT_ACTIONS.Cancel;

export interface StaffAccountRequestIssue {
  readonly field: string;
  readonly rule: string;
}

/**
 * HTTP 400 for malformed form input. `fieldErrors` is the shape consumed by
 * the common safe-error renderer; `issues` remains machine-readable for
 * callers that need to map a rule to a form control.
 */
export class StaffAccountRequestValidationError extends BadRequestException {
  readonly code = "STAFF_ACCOUNT_INVALID";
  readonly issues: readonly StaffAccountRequestIssue[];

  constructor(issues: readonly StaffAccountRequestIssue[]) {
    const fieldErrors = issues.map((issue) => ({
      field: issue.field,
      message: issue.rule,
    }));

    super({
      statusCode: 400,
      error: "Bad Request",
      code: "STAFF_ACCOUNT_INVALID",
      message: "Check the highlighted fields and try again.",
      fieldErrors,
      issues,
    });

    this.name = "StaffAccountRequestValidationError";
    this.issues = Object.freeze([...issues]);
  }
}

export interface CreateStaffAccountDto {
  readonly loginIdentifier: string;
  readonly loginDisplay: string;
  readonly displayName: string;
  readonly role: StaffRole;
  readonly initialPassword: string;
}

export interface UpdateStaffAccountDto {
  readonly intent: StaffUpdateIntent;
  readonly hasDisplayName: boolean;
  readonly displayName: string;
  readonly hasRole: boolean;
  readonly role: StaffRole;
  readonly hasStatus: boolean;
  readonly status: AccountStatus;
}

export interface StaffPasswordResetDto {
  readonly intent: StaffPasswordResetIntent;
  readonly newPassword?: string;
}

const LOGIN_RULE =
  `Enter ${STAFF_LOGIN_MIN_CHARACTERS} to ${STAFF_LOGIN_MAX_CHARACTERS} characters using letters, numbers, ., _, -, @, or +.`;
const DISPLAY_NAME_RULE =
  `Enter 1 to ${STAFF_DISPLAY_NAME_MAX_CHARACTERS} characters.`;
const ROLE_RULE = `Choose ${STAFF_ROLES.join(" or ")}.`;
const STATUS_RULE = `Choose ${ACCOUNT_STATUSES.join(" or ")}.`;
const PASSWORD_RULE =
  `Enter ${PASSWORD_MIN_CODE_POINTS} to ${PASSWORD_MAX_CODE_POINTS} characters. Do not use a common password.`;
const ACTION_RULE = "Choose an available form action.";
const UNKNOWN_FIELD_RULE =
  "Remove fields that are not part of this form and try again.";
const UUID_RULE = "Choose a valid staff account.";

const CREATE_FIELDS = new Set([
  "_csrf",
  "intent",
  "action",
  "loginIdentifier",
  "displayName",
  "role",
  "initialPassword",
  "password",
  "newPassword",
  "status",
]);

const UPDATE_FIELDS = new Set([
  "_csrf",
  "intent",
  "action",
  "displayName",
  "role",
  "status",
]);

const PASSWORD_RESET_FIELDS = new Set([
  "_csrf",
  "intent",
  "action",
  "newPassword",
  "initialPassword",
  "password",
]);

/**
 * Alias vocabulary is intentionally enumerated. New spellings must be added
 * explicitly rather than inferred from a submitted string.
 */
const ACTION_ALIASES: Readonly<Record<string, StaffAccountAction>> =
  Object.freeze({
    create: STAFF_ACCOUNT_ACTIONS.Create,
    save: STAFF_ACCOUNT_ACTIONS.Save,
    update: STAFF_ACCOUNT_ACTIONS.Save,
    "save-changes": STAFF_ACCOUNT_ACTIONS.Save,
    activate: STAFF_ACCOUNT_ACTIONS.Activate,
    deactivate: STAFF_ACCOUNT_ACTIONS.Deactivate,
    "request-deactivation": STAFF_ACCOUNT_ACTIONS.Deactivate,
    "confirm-deactivate": STAFF_ACCOUNT_ACTIONS.ConfirmDeactivation,
    "confirm-deactivation": STAFF_ACCOUNT_ACTIONS.ConfirmDeactivation,
    "execute-deactivation": STAFF_ACCOUNT_ACTIONS.ConfirmDeactivation,
    demote: STAFF_ACCOUNT_ACTIONS.Demote,
    "request-demotion": STAFF_ACCOUNT_ACTIONS.Demote,
    "confirm-demote": STAFF_ACCOUNT_ACTIONS.ConfirmDemotion,
    "confirm-demotion": STAFF_ACCOUNT_ACTIONS.ConfirmDemotion,
    "execute-demotion": STAFF_ACCOUNT_ACTIONS.ConfirmDemotion,
    "confirm-update": STAFF_ACCOUNT_ACTIONS.ConfirmUpdate,
    "confirm-changes": STAFF_ACCOUNT_ACTIONS.ConfirmUpdate,
    "confirm-save": STAFF_ACCOUNT_ACTIONS.ConfirmUpdate,
    "reset-password": STAFF_ACCOUNT_ACTIONS.ResetPassword,
    "request-password-reset": STAFF_ACCOUNT_ACTIONS.ResetPassword,
    "set-initial-password": STAFF_ACCOUNT_ACTIONS.ResetPassword,
    "confirm-reset-password": STAFF_ACCOUNT_ACTIONS.ConfirmPasswordReset,
    "confirm-password-reset": STAFF_ACCOUNT_ACTIONS.ConfirmPasswordReset,
    "confirm-set-initial-password":
      STAFF_ACCOUNT_ACTIONS.ConfirmPasswordReset,
    cancel: STAFF_ACCOUNT_ACTIONS.Cancel,
  });

const UPDATE_INTENTS: readonly StaffUpdateIntent[] = Object.freeze([
  STAFF_ACCOUNT_ACTIONS.Save,
  STAFF_ACCOUNT_ACTIONS.Activate,
  STAFF_ACCOUNT_ACTIONS.Deactivate,
  STAFF_ACCOUNT_ACTIONS.ConfirmDeactivation,
  STAFF_ACCOUNT_ACTIONS.Demote,
  STAFF_ACCOUNT_ACTIONS.ConfirmDemotion,
  STAFF_ACCOUNT_ACTIONS.ConfirmUpdate,
  STAFF_ACCOUNT_ACTIONS.Cancel,
]);

const PASSWORD_RESET_INTENTS: readonly StaffPasswordResetIntent[] =
  Object.freeze([
    STAFF_ACCOUNT_ACTIONS.ResetPassword,
    STAFF_ACCOUNT_ACTIONS.ConfirmPasswordReset,
    STAFF_ACCOUNT_ACTIONS.Cancel,
  ]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(source: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(source, key);
}

function rejectUnknownFields(
  source: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  issues: StaffAccountRequestIssue[],
): void {
  let foundUnknown = false;

  for (const key of Object.getOwnPropertyNames(source)) {
    if (!allowed.has(key)) {
      foundUnknown = true;
      break;
    }
  }

  if (
    !foundUnknown &&
    Object.getOwnPropertySymbols(source).length > 0
  ) {
    foundUnknown = true;
  }

  if (foundUnknown) {
    issues.push({ field: "form", rule: UNKNOWN_FIELD_RULE });
  }
}

function requireFormBody(body: unknown): Record<string, unknown> {
  if (!isRecord(body)) {
    throw new StaffAccountRequestValidationError([
      { field: "form", rule: "Submit the form again." },
    ]);
  }

  return body;
}

function readString(
  source: Record<string, unknown>,
  key: string,
  issues: StaffAccountRequestIssue[],
  rule: string,
): string | undefined {
  if (!hasOwn(source, key)) {
    return undefined;
  }

  const value = source[key];
  if (typeof value !== "string") {
    issues.push({ field: key, rule });
    return undefined;
  }

  return value;
}

function parseRoleValue(
  value: string,
  issues: StaffAccountRequestIssue[],
): StaffRole | null {
  if (value === StaffRole.Admin || value === StaffRole.Staff) {
    return value;
  }

  issues.push({ field: "role", rule: ROLE_RULE });
  return null;
}

function parseStatusValue(
  value: string,
  issues: StaffAccountRequestIssue[],
): AccountStatus | null {
  if (value === "active" || value === "deactivated") {
    return value;
  }

  issues.push({ field: "status", rule: STATUS_RULE });
  return null;
}

function readAction(
  source: Record<string, unknown>,
  issues: StaffAccountRequestIssue[],
): StaffAccountAction | undefined {
  const values: string[] = [];

  for (const key of ["intent", "action"] as const) {
    if (!hasOwn(source, key)) {
      continue;
    }

    const value = source[key];
    if (typeof value !== "string" || value.trim().length === 0) {
      issues.push({ field: key, rule: ACTION_RULE });
      continue;
    }

    values.push(value.trim());
  }

  if (values.length === 0) {
    return undefined;
  }

  const resolved = values.map(
    (value) => ACTION_ALIASES[value] ?? null,
  );

  if (resolved.some((value) => value === null)) {
    issues.push({ field: "intent", rule: ACTION_RULE });
    return undefined;
  }

  const [first, ...rest] = resolved as StaffAccountAction[];
  if (rest.some((value) => value !== first)) {
    issues.push({
      field: "intent",
      rule: "Submit only one form action.",
    });
    return undefined;
  }

  return first;
}

function requireUpdateIntent(
  action: StaffAccountAction | undefined,
): StaffUpdateIntent {
  if (action === undefined) {
    return STAFF_ACCOUNT_ACTIONS.Save;
  }

  if ((UPDATE_INTENTS as readonly string[]).includes(action)) {
    return action as StaffUpdateIntent;
  }

  throw new StaffAccountRequestValidationError([
    { field: "intent", rule: "This action is not available for staff details." },
  ]);
}

function requirePasswordResetIntent(
  action: StaffAccountAction | undefined,
): StaffPasswordResetIntent {
  const resolved = action ?? STAFF_ACCOUNT_ACTIONS.ResetPassword;

  if ((PASSWORD_RESET_INTENTS as readonly string[]).includes(resolved)) {
    return resolved as StaffPasswordResetIntent;
  }

  throw new StaffAccountRequestValidationError([
    {
      field: "intent",
      rule: "This action is not available for a password reset.",
    },
  ]);
}

function readPassword(
  source: Record<string, unknown>,
  keys: readonly string[],
  field: string,
  issues: StaffAccountRequestIssue[],
): string | undefined {
  const supplied: Array<{ key: string; value: string }> = [];

  for (const key of keys) {
    if (!hasOwn(source, key)) {
      continue;
    }

    const value = source[key];
    if (typeof value !== "string") {
      issues.push({ field, rule: PASSWORD_RULE });
      continue;
    }

    supplied.push({ key, value });
  }

  if (supplied.length > 1) {
    const [first, ...rest] = supplied;
    if (rest.some((entry) => entry.value !== first.value)) {
      issues.push({
        field,
        rule: "Enter the new password once.",
      });
      return undefined;
    }
  }

  return supplied[0]?.value;
}

function validatePassword(
  value: string | undefined,
  field: string,
  issues: StaffAccountRequestIssue[],
  required: boolean,
): string | undefined {
  if (value === undefined) {
    if (required) {
      issues.push({ field, rule: PASSWORD_RULE });
    }
    return undefined;
  }

  if (!isNewPasswordAllowed(value)) {
    issues.push({ field, rule: PASSWORD_RULE });
    return undefined;
  }

  return value;
}

function throwIfInvalid(
  issues: readonly StaffAccountRequestIssue[],
): void {
  if (issues.length > 0) {
    throw new StaffAccountRequestValidationError(issues);
  }
}

/** Parses the new-account form. Unknown or duplicate fields fail closed. */
export function parseCreateStaffAccountDto(
  body: unknown,
): CreateStaffAccountDto {
  const source = requireFormBody(body);
  const issues: StaffAccountRequestIssue[] = [];
  rejectUnknownFields(source, CREATE_FIELDS, issues);

  const action = readAction(source, issues);
  if (action !== undefined && action !== STAFF_ACCOUNT_ACTIONS.Create) {
    issues.push({
      field: "intent",
      rule: "This action is not available when adding a staff member.",
    });
  }

  const rawLogin = readString(
    source,
    "loginIdentifier",
    issues,
    LOGIN_RULE,
  );
  const loginDisplay = rawLogin?.trim() ?? "";
  const normalizedLogin =
    rawLogin === undefined
      ? ""
      : normalizeStaffLoginIdentifier(rawLogin);

  if (
    rawLogin === undefined ||
    !isStaffLoginDisplayValid(loginDisplay) ||
    !isStaffLoginIdentifierValid(normalizedLogin)
  ) {
    if (rawLogin !== undefined || !hasOwn(source, "loginIdentifier")) {
      issues.push({ field: "loginIdentifier", rule: LOGIN_RULE });
    }
  }

  const rawDisplayName = readString(
    source,
    "displayName",
    issues,
    DISPLAY_NAME_RULE,
  );
  const displayName = normalizeStaffDisplayName(rawDisplayName);
  if (
    rawDisplayName === undefined ||
    !isStaffDisplayNameValid(displayName)
  ) {
    if (rawDisplayName !== undefined || !hasOwn(source, "displayName")) {
      issues.push({ field: "displayName", rule: DISPLAY_NAME_RULE });
    }
  }

  let role = StaffRole.Staff;
  if (hasOwn(source, "role")) {
    const rawRole = readString(source, "role", issues, ROLE_RULE);
    if (rawRole !== undefined) {
      role = parseRoleValue(rawRole, issues) ?? StaffRole.Staff;
    }
  } else {
    role = StaffRole.Staff;
  }

  if (hasOwn(source, "status")) {
    const rawStatus = readString(source, "status", issues, STATUS_RULE);
    if (rawStatus !== undefined) {
      const status = parseStatusValue(rawStatus, issues);
      if (status !== null && status !== "active") {
        issues.push({
          field: "status",
          rule: "New staff members start with active status.",
        });
      }
    }
  }

  const rawPassword = readPassword(
    source,
    ["initialPassword", "password", "newPassword"],
    "initialPassword",
    issues,
  );
  const initialPassword = validatePassword(
    rawPassword,
    "initialPassword",
    issues,
    true,
  );

  throwIfInvalid(issues);

  return Object.freeze({
    loginIdentifier: rawLogin as string,
    loginDisplay,
    displayName,
    role,
    initialPassword: initialPassword as string,
  });
}

/** Parses the shared staff-edit form and its explicit action intent. */
export function parseUpdateStaffAccountDto(
  body: unknown,
): UpdateStaffAccountDto {
  const source = requireFormBody(body);
  const issues: StaffAccountRequestIssue[] = [];
  rejectUnknownFields(source, UPDATE_FIELDS, issues);

  const intent = requireUpdateIntent(readAction(source, issues));
  const hasDisplayName = hasOwn(source, "displayName");
  const rawDisplayName = readString(
    source,
    "displayName",
    issues,
    DISPLAY_NAME_RULE,
  );
  const displayName = normalizeStaffDisplayName(rawDisplayName);

  if (
    hasDisplayName &&
    (rawDisplayName === undefined || !isStaffDisplayNameValid(displayName))
  ) {
    if (rawDisplayName !== undefined) {
      issues.push({ field: "displayName", rule: DISPLAY_NAME_RULE });
    }
  }

  const hasRole = hasOwn(source, "role");
  const rawRole = readString(source, "role", issues, ROLE_RULE);
  const parsedRole =
    hasRole && rawRole !== undefined
      ? parseRoleValue(rawRole, issues)
      : null;

  const hasStatus = hasOwn(source, "status");
  const rawStatus = readString(source, "status", issues, STATUS_RULE);
  const parsedStatus =
    hasStatus && rawStatus !== undefined
      ? parseStatusValue(rawStatus, issues)
      : null;

  throwIfInvalid(issues);

  return Object.freeze({
    intent,
    hasDisplayName,
    displayName,
    hasRole,
    role: parsedRole ?? StaffRole.Staff,
    hasStatus,
    status: parsedStatus ?? "active",
  });
}

/**
 * Parses the Administrator password-reset form. Password values are only
 * returned for an executable reset; callers must never render them back.
 */
export function parseStaffPasswordResetDto(
  body: unknown,
): StaffPasswordResetDto {
  const source = requireFormBody(body);
  const issues: StaffAccountRequestIssue[] = [];
  rejectUnknownFields(source, PASSWORD_RESET_FIELDS, issues);

  const intent = requirePasswordResetIntent(readAction(source, issues));
  const rawPassword = readPassword(
    source,
    ["newPassword", "initialPassword", "password"],
    "newPassword",
    issues,
  );
  const required = intent !== STAFF_ACCOUNT_ACTIONS.Cancel;
  const newPassword = validatePassword(
    rawPassword,
    "newPassword",
    issues,
    required,
  );

  throwIfInvalid(issues);

  return Object.freeze({
    intent,
    ...(newPassword !== undefined ? { newPassword } : {}),
  });
}

const CANONICAL_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isStaffAccountUuid(value: unknown): value is string {
  return typeof value === "string" && CANONICAL_UUID.test(value);
}

/** Rejects malformed route identifiers before any service lookup or write. */
export function parseStaffAccountId(value: unknown): string {
  if (!isStaffAccountUuid(value)) {
    throw new StaffAccountRequestValidationError([
      { field: "id", rule: UUID_RULE },
    ]);
  }

  return value.toLowerCase();
}

/**
 * Route-specific action/field compatibility. The action is authoritative:
 * an activation/deactivation or role action changes only that part of the
 * account even if the edit form submitted other safe fields with the named
 * submit button. Unknown fields and invalid values have already failed
 * before this point.
 */
export function assertStaffUpdateIntentFields(
  dto: UpdateStaffAccountDto,
): void {
  const hasAnyField = dto.hasDisplayName || dto.hasRole || dto.hasStatus;

  if (
    (dto.intent === STAFF_ACCOUNT_ACTIONS.Save ||
      dto.intent === STAFF_ACCOUNT_ACTIONS.ConfirmUpdate) &&
    !hasAnyField
  ) {
    throw new StaffAccountRequestValidationError([
      {
        field: "form",
        rule: "Change at least one staff detail before saving.",
      },
    ]);
  }
}

export const STAFF_ACCOUNT_DTO_FIELDS = Object.freeze({
  create: Object.freeze([...CREATE_FIELDS]),
  update: Object.freeze([...UPDATE_FIELDS]),
  passwordReset: Object.freeze([...PASSWORD_RESET_FIELDS]),
});