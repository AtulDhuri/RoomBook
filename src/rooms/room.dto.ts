import { BadRequestException } from "@nestjs/common";

import {
  ROOM_CAPACITY_MAX,
  ROOM_CAPACITY_MIN,
  ROOM_NUMBER_MAX_CHARACTERS,
  ROOM_NUMBER_MIN_CHARACTERS,
  ROOM_STATUSES,
  ROOM_TYPE_MAX_CHARACTERS,
  RoomStatus,
  isRoomNumberValid,
  isRoomStatus,
  isRoomTypeValid,
  isRoomUuid,
  normalizeRoomNumber,
  normalizeRoomType,
  parseExactRoomRate,
  parseRoomCapacity,
} from "./room-validation";

export interface RoomRequestIssue {
  readonly field: string;
  readonly rule: string;
}

/** HTTP 400 for malformed Room form input. */
export class RoomRequestValidationError extends BadRequestException {
  readonly code = "ROOM_INVALID";
  readonly issues: readonly RoomRequestIssue[];

  constructor(issues: readonly RoomRequestIssue[]) {
    const fieldErrors = issues.map((issue) => ({
      field: issue.field,
      message: issue.rule,
    }));

    super({
      statusCode: 400,
      error: "Bad Request",
      code: "ROOM_INVALID",
      message: "Check the highlighted fields and try again.",
      fieldErrors,
      issues,
    });

    this.name = "RoomRequestValidationError";
    this.issues = Object.freeze([...issues]);
  }
}

export interface CreateRoomDto {
  readonly roomNumber: string;
  readonly roomType: string | null;
  readonly capacity: number;
  /** Canonical exact decimal string with two fractional digits. */
  readonly baseNightlyRate: string;
}

export interface UpdateRoomDto {
  readonly roomNumber?: string;
  readonly roomType?: string | null;
  readonly capacity?: number;
  readonly baseNightlyRate?: string;
}

export interface RoomStatusDto {
  readonly status: RoomStatus;
}

const ROOM_NUMBER_RULE =
  `Enter a room number of ${ROOM_NUMBER_MIN_CHARACTERS} to ${ROOM_NUMBER_MAX_CHARACTERS} characters.`;
const ROOM_TYPE_RULE =
  `Enter a room type of at most ${ROOM_TYPE_MAX_CHARACTERS} characters.`;
const CAPACITY_RULE =
  `Enter a whole-number capacity from ${ROOM_CAPACITY_MIN} to ${ROOM_CAPACITY_MAX}.`;
const RATE_RULE =
  "Enter a nightly rate from 0.00 to 9,999,999.99 with at most two decimal places.";
const STATUS_RULE = `Choose ${ROOM_STATUSES.join(" or ")}.`;
const ACTION_RULE = "Choose an available form action.";
const UNKNOWN_FIELD_RULE =
  "Remove fields that are not part of this form and try again.";
const UUID_RULE = "Choose a valid room.";

const CREATE_FIELDS = new Set([
  "_csrf",
  "intent",
  "action",
  "roomNumber",
  "roomType",
  "capacity",
  "baseNightlyRate",
]);

const UPDATE_FIELDS = new Set(CREATE_FIELDS);

const STATUS_FIELDS = new Set([
  "_csrf",
  "intent",
  "action",
  "status",
]);

const CREATE_ACTIONS = new Set(["create", "save"]);
const UPDATE_ACTIONS = new Set(["save", "update"]);
const STATUS_ACTIONS: Readonly<Record<string, RoomStatus>> =
  Object.freeze({
    activate: "active",
    reactivate: "active",
    deactivate: "deactivated",
    "confirm-deactivation": "deactivated",
  });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(source: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(source, key);
}

function rejectUnknownFields(
  source: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  issues: RoomRequestIssue[],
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
    throw new RoomRequestValidationError([
      { field: "form", rule: "Submit the form again." },
    ]);
  }

  return body;
}

function readString(
  source: Record<string, unknown>,
  key: string,
  rule: string,
  issues: RoomRequestIssue[],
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
  issues: RoomRequestIssue[],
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

function parseRoomType(
  source: Record<string, unknown>,
  issues: RoomRequestIssue[],
): string | null | undefined {
  if (!hasOwn(source, "roomType")) {
    return undefined;
  }

  const raw = readString(source, "roomType", ROOM_TYPE_RULE, issues);
  if (raw === undefined) {
    return undefined;
  }

  const normalized = normalizeRoomType(raw);
  if (!isRoomTypeValid(normalized)) {
    issues.push({ field: "roomType", rule: ROOM_TYPE_RULE });
    return undefined;
  }

  return normalized;
}

function parseCapacity(
  source: Record<string, unknown>,
  issues: RoomRequestIssue[],
): number | undefined {
  if (!hasOwn(source, "capacity")) {
    return undefined;
  }

  const raw = readString(source, "capacity", CAPACITY_RULE, issues);
  if (raw === undefined) {
    return undefined;
  }

  const capacity = parseRoomCapacity(raw);
  if (capacity === null) {
    issues.push({ field: "capacity", rule: CAPACITY_RULE });
    return undefined;
  }

  return capacity;
}

function parseRate(
  source: Record<string, unknown>,
  issues: RoomRequestIssue[],
): string | undefined {
  if (!hasOwn(source, "baseNightlyRate")) {
    return undefined;
  }

  const raw = readString(
    source,
    "baseNightlyRate",
    RATE_RULE,
    issues,
  );
  if (raw === undefined) {
    return undefined;
  }

  const rate = parseExactRoomRate(raw);
  if (rate === null) {
    issues.push({ field: "baseNightlyRate", rule: RATE_RULE });
    return undefined;
  }

  return rate.normalized;
}

function throwIfInvalid(
  issues: readonly RoomRequestIssue[],
): void {
  if (issues.length > 0) {
    throw new RoomRequestValidationError(issues);
  }
}

/** Parses the new-room form with a strict field allowlist. */
export function parseCreateRoomDto(body: unknown): CreateRoomDto {
  const source = requireFormBody(body);
  const issues: RoomRequestIssue[] = [];
  rejectUnknownFields(source, CREATE_FIELDS, issues);
  readAction(source, CREATE_ACTIONS, issues);

  const rawRoomNumber = readString(
    source,
    "roomNumber",
    ROOM_NUMBER_RULE,
    issues,
  );
  const roomNumber = normalizeRoomNumber(rawRoomNumber);
  if (rawRoomNumber === undefined || !isRoomNumberValid(roomNumber)) {
    issues.push({ field: "roomNumber", rule: ROOM_NUMBER_RULE });
  }

  const parsedRoomType = parseRoomType(source, issues);
  const capacity = parseCapacity(source, issues);
  const baseNightlyRate = parseRate(source, issues);

  if (capacity === undefined && !hasOwn(source, "capacity")) {
    issues.push({ field: "capacity", rule: CAPACITY_RULE });
  }
  if (
    baseNightlyRate === undefined &&
    !hasOwn(source, "baseNightlyRate")
  ) {
    issues.push({ field: "baseNightlyRate", rule: RATE_RULE });
  }

  throwIfInvalid(issues);

  return Object.freeze({
    roomNumber,
    roomType: parsedRoomType === undefined ? null : parsedRoomType,
    capacity: capacity as number,
    baseNightlyRate: baseNightlyRate as string,
  });
}

/**
 * Parses a room edit. Omitted fields are preserved by the service; a supplied
 * blank room type clears the optional value.
 */
export function parseUpdateRoomDto(body: unknown): UpdateRoomDto {
  const source = requireFormBody(body);
  const issues: RoomRequestIssue[] = [];
  rejectUnknownFields(source, UPDATE_FIELDS, issues);
  readAction(source, UPDATE_ACTIONS, issues);

  const dto: {
    roomNumber?: string;
    roomType?: string | null;
    capacity?: number;
    baseNightlyRate?: string;
  } = {};

  if (hasOwn(source, "roomNumber")) {
    const rawRoomNumber = readString(
      source,
      "roomNumber",
      ROOM_NUMBER_RULE,
      issues,
    );
    const roomNumber = normalizeRoomNumber(rawRoomNumber);
    if (rawRoomNumber === undefined || !isRoomNumberValid(roomNumber)) {
      issues.push({ field: "roomNumber", rule: ROOM_NUMBER_RULE });
    } else {
      dto.roomNumber = roomNumber;
    }
  }

  if (hasOwn(source, "roomType")) {
    const parsedRoomType = parseRoomType(source, issues);
    if (parsedRoomType !== undefined) {
      dto.roomType = parsedRoomType;
    }
  }

  if (hasOwn(source, "capacity")) {
    const capacity = parseCapacity(source, issues);
    if (capacity !== undefined) {
      dto.capacity = capacity;
    }
  }

  if (hasOwn(source, "baseNightlyRate")) {
    const baseNightlyRate = parseRate(source, issues);
    if (baseNightlyRate !== undefined) {
      dto.baseNightlyRate = baseNightlyRate;
    }
  }

  if (
    !hasOwn(source, "roomNumber") &&
    !hasOwn(source, "roomType") &&
    !hasOwn(source, "capacity") &&
    !hasOwn(source, "baseNightlyRate")
  ) {
    issues.push({
      field: "form",
      rule: "Change at least one room detail before saving.",
    });
  }

  throwIfInvalid(issues);
  return Object.freeze(dto);
}

/** Parses the activate/deactivate form. */
export function parseRoomStatusDto(body: unknown): RoomStatusDto {
  const source = requireFormBody(body);
  const issues: RoomRequestIssue[] = [];
  rejectUnknownFields(source, STATUS_FIELDS, issues);

  const action = readAction(
    source,
    new Set(Object.keys(STATUS_ACTIONS)),
    issues,
  );

  let status: RoomStatus | undefined;
  if (hasOwn(source, "status")) {
    const rawStatus = readString(
      source,
      "status",
      STATUS_RULE,
      issues,
    );
    if (rawStatus !== undefined) {
      if (!isRoomStatus(rawStatus)) {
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
        rule: "Submit only one room status.",
      });
    } else {
      status = actionStatus;
    }
  }

  if (status === undefined && !hasOwn(source, "status")) {
    issues.push({ field: "status", rule: STATUS_RULE });
  }

  throwIfInvalid(issues);

  return Object.freeze({ status: status as RoomStatus });
}

/** Rejects malformed route identifiers before any service lookup or write. */
export function parseRoomId(value: unknown): string {
  if (!isRoomUuid(value)) {
    throw new RoomRequestValidationError([
      { field: "id", rule: UUID_RULE },
    ]);
  }

  return value.toLowerCase();
}

export const ROOM_DTO_FIELDS = Object.freeze({
  create: Object.freeze([...CREATE_FIELDS]),
  update: Object.freeze([...UPDATE_FIELDS]),
  status: Object.freeze([...STATUS_FIELDS]),
});
export { isRoomUuid } from "./room-validation";