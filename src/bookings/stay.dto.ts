import { BadRequestException } from "@nestjs/common";

import { isRoomUuid } from "../rooms/room-validation";

export interface StayRequestIssue {
  readonly field: string;
  readonly rule: string;
}

/** HTTP 400 for a malformed stay-transition request. */
export class StayRequestValidationError extends BadRequestException {
  readonly code = "STAY_INVALID";
  readonly issues: readonly StayRequestIssue[];

  constructor(issues: readonly StayRequestIssue[]) {
    const fieldErrors = issues.map((issue) => ({
      field: issue.field,
      message: issue.rule,
    }));

    super({
      statusCode: 400,
      error: "Bad Request",
      code: "STAY_INVALID",
      message: "Check the stay request and try again.",
      fieldErrors,
      issues,
    });

    this.name = "StayRequestValidationError";
    this.issues = Object.freeze([...issues]);
  }
}

export type StayFormAction = "confirm";

const ACTION_RULE = "Choose an available form action.";
const UNKNOWN_FIELD_RULE =
  "Remove fields that are not part of this form and try again.";
const BOOKING_ID_RULE = "Choose a valid booking.";

/** Stay forms submit only the CSRF token and an optional form action. */
const STAY_FORM_FIELDS = new Set(["_csrf", "intent", "action"]);
const CHECK_IN_ACTIONS = new Set<StayFormAction>(["confirm"]);
const CHECK_OUT_ACTIONS = new Set<StayFormAction>(["confirm"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(source: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(source, key);
}

function rejectUnknownFields(
  source: Record<string, unknown>,
  issues: StayRequestIssue[],
): void {
  let foundUnknown = false;

  for (const key of Object.getOwnPropertyNames(source)) {
    if (!STAY_FORM_FIELDS.has(key)) {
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

function requireRecord(body: unknown): Record<string, unknown> {
  if (!isRecord(body)) {
    throw new StayRequestValidationError([
      { field: "form", rule: "Submit the form again." },
    ]);
  }

  return body;
}

function readAction(
  source: Record<string, unknown>,
  allowed: ReadonlySet<StayFormAction>,
  issues: StayRequestIssue[],
): StayFormAction {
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
    return "confirm";
  }

  const [first, ...rest] = values;
  if (rest.some((value) => value !== first)) {
    issues.push({
      field: "intent",
      rule: "Submit only one form action.",
    });
    return "confirm";
  }

  if (!allowed.has(first as StayFormAction)) {
    issues.push({ field: "intent", rule: ACTION_RULE });
    return "confirm";
  }

  return first as StayFormAction;
}

function throwIfInvalid(issues: readonly StayRequestIssue[]): void {
  if (issues.length > 0) {
    throw new StayRequestValidationError(issues);
  }
}

/** Rejects a malformed Booking route identifier before any lookup. */
export function parseStayBookingId(value: unknown): string {
  if (!isRoomUuid(value)) {
    throw new StayRequestValidationError([
      { field: "id", rule: BOOKING_ID_RULE },
    ]);
  }

  return value.toLowerCase();
}

/** Parses the check-in confirmation form with a strict field allowlist. */
export function parseCheckInAction(body: unknown): StayFormAction {
  const source = requireRecord(body);
  const issues: StayRequestIssue[] = [];
  rejectUnknownFields(source, issues);
  const action = readAction(source, CHECK_IN_ACTIONS, issues);
  throwIfInvalid(issues);

  return action;
}

/** Parses the normal check-out confirmation form with a strict allowlist. */
export function parseCheckOutAction(body: unknown): StayFormAction {
  const source = requireRecord(body);
  const issues: StayRequestIssue[] = [];
  rejectUnknownFields(source, issues);
  const action = readAction(source, CHECK_OUT_ACTIONS, issues);
  throwIfInvalid(issues);

  return action;
}

export const parseCheckInForm = parseCheckInAction;
export const parseCheckOutForm = parseCheckOutAction;

export type StayAction = StayFormAction;