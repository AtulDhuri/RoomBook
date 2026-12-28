import {
  CancellationPolicyFieldIssue,
  CancellationPolicyStatus,
  CancellationPolicyValidationError,
} from "./cancellation-policy.service";
import {
  CANCELLATION_POLICY_CUTOFF_MAX_DAYS,
  CANCELLATION_POLICY_CUTOFF_MIN_DAYS,
  CANCELLATION_POLICY_NAME_MAX_CHARACTERS,
  CANCELLATION_POLICY_NAME_MIN_CHARACTERS,
  isCancellationPolicyNameValid,
  isCancellationPolicyUuid,
  isLateChargeType,
  normalizeCancellationPolicyName,
  parseCutoffDays,
  parseLateChargeValue,
} from "./cancellation-policy-validation";

export interface CreateCancellationPolicyDto {
  readonly name: string;
  readonly cutoffDays: number;
  readonly lateChargeType: "none" | "fixed" | "percent";
  readonly lateChargeValue: string;
  readonly isDefault: boolean;
}

export interface UpdateCancellationPolicyDto {
  readonly name?: string;
  readonly cutoffDays?: number;
  readonly lateChargeType?: "none" | "fixed" | "percent";
  readonly lateChargeValue?: string;
}

export interface CancellationPolicyStatusDto {
  readonly status: CancellationPolicyStatus;
}

export interface CancellationPolicyDefaultDto {
  readonly action: "default" | "set-default" | "make-default";
}

const NAME_RULE = `Enter a policy name of ${CANCELLATION_POLICY_NAME_MIN_CHARACTERS} to ${CANCELLATION_POLICY_NAME_MAX_CHARACTERS} characters.`;
const CUTOFF_RULE = `Enter a whole-number cutoff from ${CANCELLATION_POLICY_CUTOFF_MIN_DAYS} to ${CANCELLATION_POLICY_CUTOFF_MAX_DAYS} days.`;
const TYPE_RULE = "Choose no late charge, a fixed amount, or a percentage.";
const VALUE_RULE =
  "Enter the late-charge value that matches the selected type.";
const STATUS_RULE = "Choose active or deactivated.";
const ACTION_RULE = "Choose an available form action.";
const UNKNOWN_FIELD_RULE =
  "Remove fields that are not part of this form and try again.";
const UUID_RULE = "Choose a valid cancellation policy.";
const DEFAULT_RULE = "Choose whether to make this the default policy.";

const CREATE_FIELDS = new Set([
  "_csrf",
  "intent",
  "action",
  "name",
  "cutoffDays",
  "lateChargeType",
  "lateChargeValue",
  "isDefault",
]);

const UPDATE_FIELDS = new Set([
  "_csrf",
  "intent",
  "action",
  "name",
  "cutoffDays",
  "lateChargeType",
  "lateChargeValue",
]);

const STATUS_FIELDS = new Set([
  "_csrf",
  "intent",
  "action",
  "status",
]);

const DEFAULT_FIELDS = new Set(["_csrf", "intent", "action"]);

const CREATE_ACTIONS = new Set(["create", "save"]);
const UPDATE_ACTIONS = new Set(["save", "update"]);
const STATUS_ACTIONS: Readonly<Record<string, CancellationPolicyStatus>> =
  Object.freeze({
    activate: "active",
    reactivate: "active",
    deactivate: "deactivated",
    "confirm-deactivation": "deactivated",
  });
const DEFAULT_ACTIONS = new Set([
  "default",
  "set-default",
  "make-default",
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
  issues: CancellationPolicyFieldIssue[],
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
    throw new CancellationPolicyValidationError([
      { field: "form", rule: "Submit the form again." },
    ]);
  }

  return body;
}

function readString(
  source: Record<string, unknown>,
  key: string,
  rule: string,
  issues: CancellationPolicyFieldIssue[],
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

function readAction(
  source: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  issues: CancellationPolicyFieldIssue[],
): string | undefined {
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

  const [first, ...rest] = values;
  if (rest.some((value) => value !== first)) {
    issues.push({
      field: "intent",
      rule: "Submit only one form action.",
    });
    return undefined;
  }

  if (!allowed.has(first)) {
    issues.push({ field: "intent", rule: ACTION_RULE });
    return undefined;
  }

  return first;
}

function parseType(
  source: Record<string, unknown>,
  issues: CancellationPolicyFieldIssue[],
): "none" | "fixed" | "percent" | undefined {
  const raw = readString(
    source,
    "lateChargeType",
    TYPE_RULE,
    issues,
  );
  if (raw === undefined) {
    return undefined;
  }

  if (!isLateChargeType(raw)) {
    issues.push({ field: "lateChargeType", rule: TYPE_RULE });
    return undefined;
  }

  return raw;
}

function parseValue(
  source: Record<string, unknown>,
  type: "none" | "fixed" | "percent" | undefined,
  issues: CancellationPolicyFieldIssue[],
): string | undefined {
  if (!hasOwn(source, "lateChargeValue")) {
    if (type === "none") {
      return "0.00";
    }

    return undefined;
  }

  const raw = readString(
    source,
    "lateChargeValue",
    VALUE_RULE,
    issues,
  );
  if (raw === undefined) {
    return undefined;
  }

  // An edit may supply only a value; the service validates it against the
  // stored charge type, so do not judge it against "none" here.
  if (type === undefined) {
    return raw;
  }

  const normalized = parseLateChargeValue(type, raw);
  if (normalized === null) {
    issues.push({ field: "lateChargeValue", rule: VALUE_RULE });
    return undefined;
  }

  return normalized;
}

function parseIsDefault(
  source: Record<string, unknown>,
  issues: CancellationPolicyFieldIssue[],
): boolean {
  if (!hasOwn(source, "isDefault")) {
    return false;
  }

  const raw = readString(source, "isDefault", DEFAULT_RULE, issues);
  if (raw === undefined) {
    return false;
  }

  if (raw !== "true" && raw !== "false") {
    issues.push({ field: "isDefault", rule: DEFAULT_RULE });
    return false;
  }

  return raw === "true";
}

function throwIfInvalid(
  issues: readonly CancellationPolicyFieldIssue[],
): void {
  if (issues.length > 0) {
    throw new CancellationPolicyValidationError(issues);
  }
}

/** Parses the new cancellation-policy form with a strict field allowlist. */
export function parseCreateCancellationPolicyDto(
  body: unknown,
): CreateCancellationPolicyDto {
  const source = requireFormBody(body);
  const issues: CancellationPolicyFieldIssue[] = [];
  rejectUnknownFields(source, CREATE_FIELDS, issues);
  readAction(source, CREATE_ACTIONS, issues);

  const rawName = readString(source, "name", NAME_RULE, issues);
  const name = normalizeCancellationPolicyName(rawName);
  if (rawName === undefined || !isCancellationPolicyNameValid(name)) {
    issues.push({ field: "name", rule: NAME_RULE });
  }

  const rawCutoff = readString(
    source,
    "cutoffDays",
    CUTOFF_RULE,
    issues,
  );
  const cutoffDays = parseCutoffDays(rawCutoff);
  if (rawCutoff === undefined || cutoffDays === null) {
    issues.push({ field: "cutoffDays", rule: CUTOFF_RULE });
  }

  const lateChargeType = parseType(source, issues);
  if (lateChargeType === undefined && !hasOwn(source, "lateChargeType")) {
    issues.push({ field: "lateChargeType", rule: TYPE_RULE });
  }

  const lateChargeValue = parseValue(
    source,
    lateChargeType,
    issues,
  );
  if (
    lateChargeValue === undefined &&
    !hasOwn(source, "lateChargeValue") &&
    lateChargeType !== "none"
  ) {
    issues.push({ field: "lateChargeValue", rule: VALUE_RULE });
  }

  const isDefault = parseIsDefault(source, issues);

  throwIfInvalid(issues);

  return Object.freeze({
    name,
    cutoffDays: cutoffDays as number,
    lateChargeType: lateChargeType as "none" | "fixed" | "percent",
    lateChargeValue: lateChargeValue ?? "0.00",
    isDefault,
  });
}

/**
 * Parses a policy edit. Omitted fields are preserved by the service; supplied
 * values are validated as a complete resulting policy.
 */
export function parseUpdateCancellationPolicyDto(
  body: unknown,
): UpdateCancellationPolicyDto {
  const source = requireFormBody(body);
  const issues: CancellationPolicyFieldIssue[] = [];
  rejectUnknownFields(source, UPDATE_FIELDS, issues);
  readAction(source, UPDATE_ACTIONS, issues);

  const dto: {
    name?: string;
    cutoffDays?: number;
    lateChargeType?: "none" | "fixed" | "percent";
    lateChargeValue?: string;
  } = {};

  if (hasOwn(source, "name")) {
    const rawName = readString(source, "name", NAME_RULE, issues);
    const name = normalizeCancellationPolicyName(rawName);
    if (rawName === undefined || !isCancellationPolicyNameValid(name)) {
      issues.push({ field: "name", rule: NAME_RULE });
    } else {
      dto.name = name;
    }
  }

  if (hasOwn(source, "cutoffDays")) {
    const rawCutoff = readString(
      source,
      "cutoffDays",
      CUTOFF_RULE,
      issues,
    );
    const cutoffDays = parseCutoffDays(rawCutoff);
    if (rawCutoff === undefined || cutoffDays === null) {
      issues.push({ field: "cutoffDays", rule: CUTOFF_RULE });
    } else {
      dto.cutoffDays = cutoffDays;
    }
  }

  const lateChargeType = parseType(source, issues);
  if (lateChargeType !== undefined) {
    dto.lateChargeType = lateChargeType;
  }

  const lateChargeValue = parseValue(
    source,
    lateChargeType,
    issues,
  );
  if (lateChargeValue !== undefined) {
    dto.lateChargeValue = lateChargeValue;
  }

  if (
    !hasOwn(source, "name") &&
    !hasOwn(source, "cutoffDays") &&
    !hasOwn(source, "lateChargeType") &&
    !hasOwn(source, "lateChargeValue")
  ) {
    issues.push({
      field: "form",
      rule: "Change at least one cancellation-policy detail before saving.",
    });
  }

  throwIfInvalid(issues);
  return Object.freeze(dto);
}

/** Parses the activate/deactivate form. */
export function parseCancellationPolicyStatusDto(
  body: unknown,
): CancellationPolicyStatusDto {
  const source = requireFormBody(body);
  const issues: CancellationPolicyFieldIssue[] = [];
  rejectUnknownFields(source, STATUS_FIELDS, issues);

  const action = readAction(
    source,
    new Set(Object.keys(STATUS_ACTIONS)),
    issues,
  );

  let status: CancellationPolicyStatus | undefined;
  if (hasOwn(source, "status")) {
    const rawStatus = readString(
      source,
      "status",
      STATUS_RULE,
      issues,
    );
    if (rawStatus !== undefined) {
      if (rawStatus !== "active" && rawStatus !== "deactivated") {
        issues.push({ field: "status", rule: STATUS_RULE });
      } else {
        status = rawStatus;
      }
    }
  }

  if (action !== undefined) {
    const actionStatus = STATUS_ACTIONS[action];
    if (status !== undefined && status !== actionStatus) {
      issues.push({
        field: "status",
        rule: "Submit only one cancellation-policy status.",
      });
    } else {
      status = actionStatus;
    }
  }

  if (status === undefined && !hasOwn(source, "status")) {
    issues.push({ field: "status", rule: STATUS_RULE });
  }

  throwIfInvalid(issues);

  return Object.freeze({ status: status as CancellationPolicyStatus });
}

/** Parses the make-default form. */
export function parseCancellationPolicyDefaultDto(
  body: unknown,
): CancellationPolicyDefaultDto {
  const source = requireFormBody(body);
  const issues: CancellationPolicyFieldIssue[] = [];
  rejectUnknownFields(source, DEFAULT_FIELDS, issues);

  const action = readAction(source, DEFAULT_ACTIONS, issues);
  if (action === undefined && issues.length === 0) {
    issues.push({ field: "intent", rule: ACTION_RULE });
  }

  throwIfInvalid(issues);

  return Object.freeze({
    action: action as CancellationPolicyDefaultDto["action"],
  });
}

/** Rejects malformed route identifiers before any service lookup or write. */
export function parseCancellationPolicyId(value: unknown): string {
  if (!isCancellationPolicyUuid(value)) {
    throw new CancellationPolicyValidationError([
      { field: "id", rule: UUID_RULE },
    ]);
  }

  return value.toLowerCase();
}

export const CANCELLATION_POLICY_DTO_FIELDS = Object.freeze({
  create: Object.freeze([...CREATE_FIELDS]),
  update: Object.freeze([...UPDATE_FIELDS]),
  status: Object.freeze([...STATUS_FIELDS]),
  default: Object.freeze([...DEFAULT_FIELDS]),
});