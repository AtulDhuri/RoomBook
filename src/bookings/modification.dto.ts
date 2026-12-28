import { BadRequestException } from "@nestjs/common";

import { isCanonicalDate, isRoomUuid } from "../rooms/room-validation";

export interface ModificationRequestIssue {
  readonly field: string;
  readonly rule: string;
}

/** HTTP 400 for a malformed modification, extension, or early check-out form. */
export class ModificationRequestValidationError extends BadRequestException {
  readonly code = "MODIFICATION_INVALID";
  readonly issues: readonly ModificationRequestIssue[];

  constructor(issues: readonly ModificationRequestIssue[]) {
    const fieldErrors = issues.map((issue) => ({
      field: issue.field,
      message: issue.rule,
    }));

    super({
      statusCode: 400,
      error: "Bad Request",
      code: "MODIFICATION_INVALID",
      message: "Check the booking change request and try again.",
      fieldErrors,
      issues,
    });

    this.name = "ModificationRequestValidationError";
    this.issues = Object.freeze([...issues]);
  }
}

/** `review` shows the proposed change; `confirm` applies it. */
export type ModificationIntent = "review" | "confirm";

export interface EditBookingDto {
  readonly arrivalDate: string;
  readonly departureDate: string;
  readonly roomId: string;
  readonly intent: ModificationIntent;
}

export interface ExtendBookingDto {
  readonly departureDate: string;
  readonly intent: ModificationIntent;
}

export interface EarlyCheckOutDto {
  readonly intent: "confirm";
}

const BOOKING_ID_RULE = "Choose a valid booking.";
const DATE_RULE = "Enter a real calendar date in YYYY-MM-DD form.";
const ROOM_RULE = "Choose a valid room.";
const INTENT_RULE = "Choose an available form action.";
const UNKNOWN_FIELD_RULE =
  "Remove fields that are not part of this form and try again.";

const EDIT_FIELDS = new Set([
  "_csrf",
  "arrivalDate",
  "departureDate",
  "roomId",
  "intent",
]);
const EXTEND_FIELDS = new Set(["_csrf", "departureDate", "intent"]);
const EARLY_CHECK_OUT_FIELDS = new Set(["_csrf", "intent"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readOwn(source: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(source, key)
    ? source[key]
    : undefined;
}

function requireRecord(body: unknown): Record<string, unknown> {
  if (!isRecord(body)) {
    throw new ModificationRequestValidationError([
      { field: "form", rule: "Submit the form again." },
    ]);
  }

  return body;
}

function rejectUnknownFields(
  source: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  issues: ModificationRequestIssue[],
): void {
  const hasUnknown =
    Object.getOwnPropertyNames(source).some((key) => !allowed.has(key)) ||
    Object.getOwnPropertySymbols(source).length > 0;

  if (hasUnknown) {
    issues.push({ field: "form", rule: UNKNOWN_FIELD_RULE });
  }
}

function readDate(
  source: Record<string, unknown>,
  field: string,
  issues: ModificationRequestIssue[],
): string {
  const value = readOwn(source, field);

  if (!isCanonicalDate(value)) {
    issues.push({ field, rule: DATE_RULE });
    return "";
  }

  return value;
}

function readIntent(
  source: Record<string, unknown>,
  allowed: readonly string[],
  issues: ModificationRequestIssue[],
): string {
  const value = readOwn(source, "intent");

  if (typeof value !== "string" || !allowed.includes(value)) {
    issues.push({ field: "intent", rule: INTENT_RULE });
    return "";
  }

  return value;
}

function throwIfInvalid(issues: readonly ModificationRequestIssue[]): void {
  if (issues.length > 0) {
    throw new ModificationRequestValidationError(issues);
  }
}

/** Rejects a malformed Booking route identifier before any lookup. */
export function parseModificationBookingId(value: unknown): string {
  if (!isRoomUuid(value)) {
    throw new ModificationRequestValidationError([
      { field: "id", rule: BOOKING_ID_RULE },
    ]);
  }

  return value.toLowerCase();
}

/** Strict allowlist parse of the date and Room edit form. */
export function parseEditBookingForm(body: unknown): EditBookingDto {
  const source = requireRecord(body);
  const issues: ModificationRequestIssue[] = [];

  rejectUnknownFields(source, EDIT_FIELDS, issues);
  const arrivalDate = readDate(source, "arrivalDate", issues);
  const departureDate = readDate(source, "departureDate", issues);
  const roomIdValue = readOwn(source, "roomId");
  let roomId = "";

  if (isRoomUuid(roomIdValue)) {
    roomId = roomIdValue.toLowerCase();
  } else {
    issues.push({ field: "roomId", rule: ROOM_RULE });
  }

  const intent = readIntent(source, ["review", "confirm"], issues);
  throwIfInvalid(issues);

  return {
    arrivalDate,
    departureDate,
    roomId,
    intent: intent as ModificationIntent,
  };
}

/** Strict allowlist parse of the extension form. */
export function parseExtendBookingForm(body: unknown): ExtendBookingDto {
  const source = requireRecord(body);
  const issues: ModificationRequestIssue[] = [];

  rejectUnknownFields(source, EXTEND_FIELDS, issues);
  const departureDate = readDate(source, "departureDate", issues);
  const intent = readIntent(source, ["review", "confirm"], issues);
  throwIfInvalid(issues);

  return { departureDate, intent: intent as ModificationIntent };
}

/**
 * Strict allowlist parse of the early check-out confirmation. No date is
 * accepted: the actual departure is always the server Business_Date.
 */
export function parseEarlyCheckOutForm(body: unknown): EarlyCheckOutDto {
  const source = requireRecord(body);
  const issues: ModificationRequestIssue[] = [];

  rejectUnknownFields(source, EARLY_CHECK_OUT_FIELDS, issues);
  readIntent(source, ["confirm"], issues);
  throwIfInvalid(issues);

  return { intent: "confirm" };
}
