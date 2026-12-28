import {
  RoomPriceOverrideFieldIssue,
  RoomPriceOverrideValidationError,
} from "./room-price-override.service";
import {
  isCanonicalDate,
  isRoomUuid,
  parseExactRoomRate,
} from "./room-validation";

/**
 * Explicit form actions accepted by the price-override endpoints.
 *
 * A form action is only ever used to prove that the submitted form belongs to
 * the endpoint. The route itself remains authoritative for the operation.
 */
export const ROOM_PRICE_OVERRIDE_ACTIONS = Object.freeze({
  Create: "create",
  Save: "save",
  Update: "update",
  Delete: "delete",
  Remove: "remove",
  ConfirmDelete: "confirm-delete",
} as const);

export type RoomPriceOverrideDeleteAction =
  | typeof ROOM_PRICE_OVERRIDE_ACTIONS.Delete
  | typeof ROOM_PRICE_OVERRIDE_ACTIONS.Remove
  | typeof ROOM_PRICE_OVERRIDE_ACTIONS.ConfirmDelete;

export interface CreateRoomPriceOverrideDto {
  /** Inclusive first Night in canonical `YYYY-MM-DD` form. */
  readonly startDate: string;
  /** Exclusive end date in canonical `YYYY-MM-DD` form. */
  readonly endDate: string;
  /** Canonical exact decimal string with two fractional digits. */
  readonly nightlyRate: string;
}

export interface UpdateRoomPriceOverrideDto {
  readonly startDate?: string;
  readonly endDate?: string;
  readonly nightlyRate?: string;
}

export interface DeleteRoomPriceOverrideDto {
  readonly action: RoomPriceOverrideDeleteAction;
}

const DATE_RULE = "must be a real calendar date in YYYY-MM-DD form";
const DATE_ORDER_RULE = "must be after the start date";
const RATE_RULE =
  "must be a decimal string from 0.00 through 9,999,999.99 with at most two fractional digits";
const ACTION_RULE = "Choose an available form action.";
const UNKNOWN_FIELD_RULE =
  "Remove fields that are not part of this form and try again.";
const OVERRIDE_UUID_RULE =
  "must be a valid price override identifier";

const CREATE_FIELDS = new Set([
  "_csrf",
  "intent",
  "action",
  "startDate",
  "endDate",
  "nightlyRate",
]);

const UPDATE_FIELDS = new Set(CREATE_FIELDS);

const DELETE_FIELDS = new Set(["_csrf", "intent", "action"]);

const CREATE_ACTIONS = new Set<string>([
  ROOM_PRICE_OVERRIDE_ACTIONS.Create,
  ROOM_PRICE_OVERRIDE_ACTIONS.Save,
]);
const UPDATE_ACTIONS = new Set<string>([
  ROOM_PRICE_OVERRIDE_ACTIONS.Save,
  ROOM_PRICE_OVERRIDE_ACTIONS.Update,
]);
const DELETE_ACTIONS = new Set<string>([
  ROOM_PRICE_OVERRIDE_ACTIONS.Delete,
  ROOM_PRICE_OVERRIDE_ACTIONS.Remove,
  ROOM_PRICE_OVERRIDE_ACTIONS.ConfirmDelete,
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
  issues: RoomPriceOverrideFieldIssue[],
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
    throw new RoomPriceOverrideValidationError([
      { field: "form", rule: "Submit the form again." },
    ]);
  }

  return body;
}

function readString(
  source: Record<string, unknown>,
  key: string,
  rule: string,
  issues: RoomPriceOverrideFieldIssue[],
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
  issues: RoomPriceOverrideFieldIssue[],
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

function parseDate(
  source: Record<string, unknown>,
  key: "startDate" | "endDate",
  issues: RoomPriceOverrideFieldIssue[],
): string | undefined {
  const raw = readString(source, key, DATE_RULE, issues);
  if (raw === undefined) {
    return undefined;
  }

  if (!isCanonicalDate(raw)) {
    issues.push({ field: key, rule: DATE_RULE });
    return undefined;
  }

  return raw;
}

function parseNightlyRate(
  source: Record<string, unknown>,
  issues: RoomPriceOverrideFieldIssue[],
): string | undefined {
  const raw = readString(source, "nightlyRate", RATE_RULE, issues);
  if (raw === undefined) {
    return undefined;
  }

  const rate = parseExactRoomRate(raw);
  if (rate === null) {
    issues.push({ field: "nightlyRate", rule: RATE_RULE });
    return undefined;
  }

  return rate.normalized;
}

function validateDateOrder(
  startDate: string | undefined,
  endDate: string | undefined,
  issues: RoomPriceOverrideFieldIssue[],
): void {
  if (
    startDate !== undefined &&
    endDate !== undefined &&
    startDate >= endDate
  ) {
    issues.push({ field: "endDate", rule: DATE_ORDER_RULE });
  }
}

function throwIfInvalid(
  issues: readonly RoomPriceOverrideFieldIssue[],
): void {
  if (issues.length > 0) {
    throw new RoomPriceOverrideValidationError(issues);
  }
}

/** Parses the new price-override form with a strict field allowlist. */
export function parseCreateRoomPriceOverrideDto(
  body: unknown,
): CreateRoomPriceOverrideDto {
  const source = requireFormBody(body);
  const issues: RoomPriceOverrideFieldIssue[] = [];
  rejectUnknownFields(source, CREATE_FIELDS, issues);
  readAction(source, CREATE_ACTIONS, issues);

  const startDate = parseDate(source, "startDate", issues);
  const endDate = parseDate(source, "endDate", issues);
  const nightlyRate = parseNightlyRate(source, issues);

  if (startDate === undefined && !hasOwn(source, "startDate")) {
    issues.push({ field: "startDate", rule: DATE_RULE });
  }
  if (endDate === undefined && !hasOwn(source, "endDate")) {
    issues.push({ field: "endDate", rule: DATE_RULE });
  }
  if (
    nightlyRate === undefined &&
    !hasOwn(source, "nightlyRate")
  ) {
    issues.push({ field: "nightlyRate", rule: RATE_RULE });
  }

  validateDateOrder(startDate, endDate, issues);
  throwIfInvalid(issues);

  return Object.freeze({
    startDate: startDate as string,
    endDate: endDate as string,
    nightlyRate: nightlyRate as string,
  });
}

/**
 * Parses a price-override edit. Omitted fields are preserved by the service.
 * A supplied field that fails validation rejects the whole submission.
 */
export function parseUpdateRoomPriceOverrideDto(
  body: unknown,
): UpdateRoomPriceOverrideDto {
  const source = requireFormBody(body);
  const issues: RoomPriceOverrideFieldIssue[] = [];
  rejectUnknownFields(source, UPDATE_FIELDS, issues);
  readAction(source, UPDATE_ACTIONS, issues);

  const dto: {
    startDate?: string;
    endDate?: string;
    nightlyRate?: string;
  } = {};

  if (hasOwn(source, "startDate")) {
    const startDate = parseDate(source, "startDate", issues);
    if (startDate !== undefined) {
      dto.startDate = startDate;
    }
  }

  if (hasOwn(source, "endDate")) {
    const endDate = parseDate(source, "endDate", issues);
    if (endDate !== undefined) {
      dto.endDate = endDate;
    }
  }

  if (hasOwn(source, "nightlyRate")) {
    const nightlyRate = parseNightlyRate(source, issues);
    if (nightlyRate !== undefined) {
      dto.nightlyRate = nightlyRate;
    }
  }

  if (
    !hasOwn(source, "startDate") &&
    !hasOwn(source, "endDate") &&
    !hasOwn(source, "nightlyRate")
  ) {
    issues.push({
      field: "form",
      rule: "Change at least one price override detail before saving.",
    });
  }

  validateDateOrder(dto.startDate, dto.endDate, issues);
  throwIfInvalid(issues);

  return Object.freeze(dto);
}

/** Parses the remove form. Only explicit delete intents are accepted. */
export function parseDeleteRoomPriceOverrideDto(
  body: unknown,
): DeleteRoomPriceOverrideDto {
  const source = requireFormBody(body);
  const issues: RoomPriceOverrideFieldIssue[] = [];
  rejectUnknownFields(source, DELETE_FIELDS, issues);

  const action = readAction(source, DELETE_ACTIONS, issues);
  if (action === undefined && issues.length === 0) {
    issues.push({ field: "intent", rule: ACTION_RULE });
  }

  throwIfInvalid(issues);

  return Object.freeze({
    action: action as RoomPriceOverrideDeleteAction,
  });
}

/** Rejects a malformed override route identifier before any service call. */
export function parseRoomPriceOverrideId(value: unknown): string {
  if (!isRoomUuid(value)) {
    throw new RoomPriceOverrideValidationError([
      { field: "overrideId", rule: OVERRIDE_UUID_RULE },
    ]);
  }

  return value.toLowerCase();
}

export const parsePriceOverrideId = parseRoomPriceOverrideId;
export const parseOverrideId = parseRoomPriceOverrideId;

export const parseCreatePriceOverrideDto =
  parseCreateRoomPriceOverrideDto;
export const parseUpdatePriceOverrideDto =
  parseUpdateRoomPriceOverrideDto;
export const parseDeletePriceOverrideDto =
  parseDeleteRoomPriceOverrideDto;

export const PRICE_OVERRIDE_ACTIONS = ROOM_PRICE_OVERRIDE_ACTIONS;

export const ROOM_PRICE_OVERRIDE_DTO_FIELDS = Object.freeze({
  create: Object.freeze([...CREATE_FIELDS]),
  update: Object.freeze([...UPDATE_FIELDS]),
  delete: Object.freeze([...DELETE_FIELDS]),
});