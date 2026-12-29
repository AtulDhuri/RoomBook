import { BadRequestException } from "@nestjs/common";

import { isRoomUuid, parseExactRoomRate } from "../rooms/room-validation";
import { PAYMENT_METHODS, PaymentMethod } from "./payment.entity";

export interface PaymentRequestIssue {
  readonly field: string;
  readonly rule: string;
}

/** HTTP 400 for malformed manually recorded Payment form input. */
export class PaymentRequestValidationError extends BadRequestException {
  readonly code = "PAYMENT_INVALID";
  readonly issues: readonly PaymentRequestIssue[];

  constructor(issues: readonly PaymentRequestIssue[]) {
    const fieldErrors = issues.map((issue) => ({
      field: issue.field,
      message: issue.rule,
    }));

    super({
      statusCode: 400,
      error: "Bad Request",
      code: "PAYMENT_INVALID",
      message: "Check the payment details and try again.",
      fieldErrors,
      issues,
    });

    this.name = "PaymentRequestValidationError";
    this.issues = Object.freeze([...issues]);
  }
}

/**
 * Strict allowlisted form command for money already received outside the
 * application. No card, gateway, online-status, or free-text note field is
 * accepted.
 */
export interface RecordPaymentDto {
  readonly amount: string;
  readonly method: PaymentMethod;
  readonly externalReference: string | null;
  /** One-time key issued with the form. */
  readonly submissionKey: string;
  /** Set after the duplicate warning: the earlier payment that was shown. */
  readonly confirmDuplicate: string | null;
}

const SUBMISSION_KEY_RULE = "This page is old. Reload the page and try again.";
const AMOUNT_RULE =
  "Enter the amount received, greater than 0.00 and no greater than 9,999,999.99, with at most two fractional digits.";
const METHOD_RULE = `Choose ${PAYMENT_METHODS.join(", ")}.`;
const REFERENCE_RULE =
  "Enter a non-card receipt or transfer reference of at most 120 characters.";
const ACTION_RULE = "Choose an available form action.";
const UNKNOWN_FIELD_RULE =
  "Remove fields that are not part of this form and try again.";
const BOOKING_ID_RULE = "Choose a valid booking.";

const PAYMENT_FORM_FIELDS = new Set([
  "_csrf",
  "intent",
  "action",
  "amount",
  "method",
  "externalReference",
  "submissionKey",
  "confirmDuplicate",
]);
const PAYMENT_ACTIONS = new Set(["record", "create", "save"]);
const PAYMENT_METHOD_SET = new Set<string>(PAYMENT_METHODS);
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const MAX_REFERENCE_CHARACTERS = 120;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(source: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(source, key);
}

function codePointLength(value: string): number {
  return [...value].length;
}

function rejectUnknownFields(
  source: Record<string, unknown>,
  issues: PaymentRequestIssue[],
): void {
  let foundUnknown = false;

  for (const key of Object.getOwnPropertyNames(source)) {
    if (!PAYMENT_FORM_FIELDS.has(key)) {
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
    throw new PaymentRequestValidationError([
      { field: "form", rule: "Submit the form again." },
    ]);
  }

  return body;
}

function readAction(
  source: Record<string, unknown>,
  issues: PaymentRequestIssue[],
): void {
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
    return;
  }

  const [first, ...rest] = values;
  if (rest.some((value) => value !== first)) {
    issues.push({
      field: "intent",
      rule: "Submit only one form action.",
    });
    return;
  }

  if (!PAYMENT_ACTIONS.has(first)) {
    issues.push({ field: "intent", rule: ACTION_RULE });
  }
}

function parseAmount(
  source: Record<string, unknown>,
  issues: PaymentRequestIssue[],
): string | null {
  if (!hasOwn(source, "amount")) {
    issues.push({ field: "amount", rule: AMOUNT_RULE });
    return null;
  }

  const parsed = parseExactRoomRate(source.amount);
  if (parsed === null || parsed.minorUnits <= 0) {
    issues.push({ field: "amount", rule: AMOUNT_RULE });
    return null;
  }

  return parsed.normalized;
}

function parseMethod(
  source: Record<string, unknown>,
  issues: PaymentRequestIssue[],
): PaymentMethod | null {
  const value = source.method;

  if (typeof value !== "string" || !PAYMENT_METHOD_SET.has(value)) {
    issues.push({ field: "method", rule: METHOD_RULE });
    return null;
  }

  return value as PaymentMethod;
}

function parseExternalReference(
  source: Record<string, unknown>,
  issues: PaymentRequestIssue[],
): string | null {
  if (!hasOwn(source, "externalReference")) {
    return null;
  }

  const value = source.externalReference;
  if (value === undefined || value === null) {
    return null;
  }

  if (typeof value !== "string") {
    issues.push({ field: "externalReference", rule: REFERENCE_RULE });
    return null;
  }

  const trimmed = value.trim();
  if (
    codePointLength(trimmed) > MAX_REFERENCE_CHARACTERS ||
    CONTROL_CHARACTERS.test(trimmed)
  ) {
    issues.push({ field: "externalReference", rule: REFERENCE_RULE });
    return null;
  }

  return trimmed.length === 0 ? null : trimmed;
}

/** Parses the manual Payment form with a strict field allowlist. */
export function parseRecordPaymentDto(body: unknown): RecordPaymentDto {
  const source = requireRecord(body);
  const issues: PaymentRequestIssue[] = [];
  rejectUnknownFields(source, issues);
  readAction(source, issues);

  const amount = parseAmount(source, issues);
  const method = parseMethod(source, issues);
  const externalReference = parseExternalReference(source, issues);
  const submissionKey = isRoomUuid(source.submissionKey)
    ? source.submissionKey.toLowerCase()
    : null;
  if (submissionKey === null) {
    issues.push({ field: "submissionKey", rule: SUBMISSION_KEY_RULE });
  }

  if (
    issues.length > 0 ||
    amount === null ||
    method === null ||
    submissionKey === null
  ) {
    throw new PaymentRequestValidationError(issues);
  }

  return Object.freeze({
    amount,
    method,
    externalReference,
    submissionKey,
    confirmDuplicate: isRoomUuid(source.confirmDuplicate)
      ? source.confirmDuplicate.toLowerCase()
      : null,
  });
}

/** Rejects a malformed Booking route identifier before any lookup. */
export function parsePaymentBookingId(value: unknown): string {
  if (!isRoomUuid(value)) {
    throw new PaymentRequestValidationError([
      { field: "id", rule: BOOKING_ID_RULE },
    ]);
  }

  return value.toLowerCase();
}

export const parsePaymentDto = parseRecordPaymentDto;
export const parsePaymentForm = parseRecordPaymentDto;

export type PaymentDto = RecordPaymentDto;
