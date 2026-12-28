import { BadRequestException } from "@nestjs/common";

import { isCanonicalDate, isRoomUuid } from "../rooms/room-validation";
import {
  FOOD_NOTE_TEXT_MAX_CHARACTERS,
  FOOD_NOTE_TEXT_MIN_CHARACTERS,
} from "./booking-food-note.entity";

export interface FoodNoteRequestIssue {
  readonly field: string;
  readonly rule: string;
}

/**
 * HTTP 400 for malformed Food_Order_Note form input. Rules are fixed
 * strings; submitted note text is never copied into the exception.
 */
export class FoodNoteRequestValidationError extends BadRequestException {
  readonly code = "FOOD_NOTE_INVALID";
  readonly issues: readonly FoodNoteRequestIssue[];

  constructor(issues: readonly FoodNoteRequestIssue[]) {
    const fieldErrors = issues.map((issue) => ({
      field: issue.field,
      message: issue.rule,
    }));

    super({
      statusCode: 400,
      error: "Bad Request",
      code: "FOOD_NOTE_INVALID",
      message: "Check the food note and try again.",
      fieldErrors,
      issues,
    });

    this.name = "FoodNoteRequestValidationError";
    this.issues = Object.freeze([...issues]);
  }
}

/** Create command: note text is required, the service date is optional. */
export interface CreateFoodNoteDto {
  readonly noteText: string;
  readonly serviceDate: string | null;
}

/**
 * Edit command. An omitted field is left unchanged; a submitted empty
 * `serviceDate` clears the date (`null`).
 */
export interface UpdateFoodNoteDto {
  readonly noteText?: string;
  readonly serviceDate?: string | null;
}

export interface DeleteFoodNoteDto {
  readonly action: string;
}

export const NOTE_TEXT_RULE = `Enter a food note of ${FOOD_NOTE_TEXT_MIN_CHARACTERS} to ${FOOD_NOTE_TEXT_MAX_CHARACTERS.toLocaleString("en-US")} characters without disallowed control characters.`;
export const SERVICE_DATE_RULE =
  "Choose a real calendar date, or leave the service date empty.";
const ACTION_RULE = "Choose an available form action.";
const UNKNOWN_FIELD_RULE =
  "Remove fields that are not part of this form and try again.";
const BOOKING_ID_RULE = "Choose a valid booking.";
const NOTE_ID_RULE = "Choose a valid food note.";

const NOTE_FIELDS = new Set([
  "_csrf",
  "intent",
  "action",
  "noteText",
  "serviceDate",
]);
const DELETE_FIELDS = new Set(["_csrf", "intent", "action"]);
const CREATE_ACTIONS = new Set(["create", "add", "save"]);
const UPDATE_ACTIONS = new Set(["save", "update"]);
const DELETE_ACTIONS = new Set(["delete", "remove", "confirm-delete"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(source: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(source, key);
}

/** Normalizes CR/CRLF to LF and trims surrounding whitespace. */
export function normalizeFoodNoteText(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }

  return value.replace(/\r\n?/g, "\n").trim();
}

function hasDisallowedControlCharacters(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    const isC0Control = codePoint <= 0x1f;
    const isC1Control = codePoint >= 0x7f && codePoint <= 0x9f;

    // LF is retained for multiline notes; all other controls are rejected.
    if ((isC0Control && codePoint !== 0x0a) || isC1Control) {
      return true;
    }
  }

  return false;
}

/** True when the text is 1-1,000 code points after normalization. */
export function isFoodNoteTextValid(value: unknown): value is string {
  const normalized = normalizeFoodNoteText(value);
  if (normalized.length === 0) {
    return false;
  }

  const length = [...normalized].length;

  return (
    length >= FOOD_NOTE_TEXT_MIN_CHARACTERS &&
    length <= FOOD_NOTE_TEXT_MAX_CHARACTERS &&
    !hasDisallowedControlCharacters(normalized)
  );
}

function requireRecord(body: unknown): Record<string, unknown> {
  if (!isRecord(body)) {
    throw new FoodNoteRequestValidationError([
      { field: "form", rule: "Submit the form again." },
    ]);
  }

  return body;
}

function rejectUnknownFields(
  source: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  issues: FoodNoteRequestIssue[],
): void {
  const hasUnknownName = Object.getOwnPropertyNames(source).some(
    (key) => !allowed.has(key),
  );

  if (hasUnknownName || Object.getOwnPropertySymbols(source).length > 0) {
    issues.push({ field: "form", rule: UNKNOWN_FIELD_RULE });
  }
}

function readAction(
  source: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  issues: FoodNoteRequestIssue[],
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
    issues.push({ field: "intent", rule: "Submit only one form action." });
    return undefined;
  }

  if (!allowed.has(first)) {
    issues.push({ field: "intent", rule: ACTION_RULE });
    return undefined;
  }

  return first;
}

/**
 * Reads the optional service date. A missing field is `undefined`; an
 * empty or whitespace-only value is `null`; otherwise it must be a real
 * canonical `YYYY-MM-DD` date.
 */
function readServiceDate(
  source: Record<string, unknown>,
  issues: FoodNoteRequestIssue[],
): string | null | undefined {
  if (!hasOwn(source, "serviceDate")) {
    return undefined;
  }

  const value = source.serviceDate;
  if (typeof value !== "string") {
    issues.push({ field: "serviceDate", rule: SERVICE_DATE_RULE });
    return undefined;
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (!isCanonicalDate(trimmed)) {
    issues.push({ field: "serviceDate", rule: SERVICE_DATE_RULE });
    return undefined;
  }

  return trimmed;
}

function readNoteText(
  source: Record<string, unknown>,
  issues: FoodNoteRequestIssue[],
): string | undefined {
  if (!hasOwn(source, "noteText")) {
    return undefined;
  }

  const value = source.noteText;
  if (typeof value !== "string" || !isFoodNoteTextValid(value)) {
    issues.push({ field: "noteText", rule: NOTE_TEXT_RULE });
    return undefined;
  }

  return normalizeFoodNoteText(value);
}

function throwIfInvalid(issues: readonly FoodNoteRequestIssue[]): void {
  if (issues.length > 0) {
    throw new FoodNoteRequestValidationError(issues);
  }
}

/** Parses the add-note form with a strict field allowlist. */
export function parseCreateFoodNoteDto(body: unknown): CreateFoodNoteDto {
  const source = requireRecord(body);
  const issues: FoodNoteRequestIssue[] = [];
  rejectUnknownFields(source, NOTE_FIELDS, issues);
  readAction(source, CREATE_ACTIONS, issues);

  const noteText = readNoteText(source, issues);
  if (!hasOwn(source, "noteText")) {
    issues.push({ field: "noteText", rule: NOTE_TEXT_RULE });
  }

  const serviceDate = readServiceDate(source, issues);

  throwIfInvalid(issues);

  return Object.freeze({
    noteText: noteText as string,
    serviceDate: serviceDate ?? null,
  });
}

/** Parses an edit. Omitted fields are preserved by the service. */
export function parseUpdateFoodNoteDto(body: unknown): UpdateFoodNoteDto {
  const source = requireRecord(body);
  const issues: FoodNoteRequestIssue[] = [];
  rejectUnknownFields(source, NOTE_FIELDS, issues);
  readAction(source, UPDATE_ACTIONS, issues);

  const noteText = readNoteText(source, issues);
  const serviceDate = readServiceDate(source, issues);

  if (!hasOwn(source, "noteText") && !hasOwn(source, "serviceDate")) {
    issues.push({
      field: "form",
      rule: "Change the note text or service date before saving.",
    });
  }

  throwIfInvalid(issues);

  return Object.freeze({
    ...(noteText !== undefined ? { noteText } : {}),
    ...(serviceDate !== undefined ? { serviceDate } : {}),
  });
}

/** Parses the remove form. Only explicit remove intents are accepted. */
export function parseDeleteFoodNoteDto(body: unknown): DeleteFoodNoteDto {
  const source = requireRecord(body);
  const issues: FoodNoteRequestIssue[] = [];
  rejectUnknownFields(source, DELETE_FIELDS, issues);

  const action = readAction(source, DELETE_ACTIONS, issues);
  if (action === undefined && issues.length === 0) {
    issues.push({ field: "intent", rule: ACTION_RULE });
  }

  throwIfInvalid(issues);

  return Object.freeze({ action: action as string });
}

/** Rejects a malformed Booking route identifier before any lookup. */
export function parseFoodNoteBookingId(value: unknown): string {
  if (!isRoomUuid(value)) {
    throw new FoodNoteRequestValidationError([
      { field: "id", rule: BOOKING_ID_RULE },
    ]);
  }

  return value.toLowerCase();
}

/** Rejects a malformed note route identifier before any lookup. */
export function parseFoodNoteId(value: unknown): string {
  if (!isRoomUuid(value)) {
    throw new FoodNoteRequestValidationError([
      { field: "noteId", rule: NOTE_ID_RULE },
    ]);
  }

  return value.toLowerCase();
}

export const FOOD_NOTE_DTO_FIELDS = Object.freeze({
  create: Object.freeze([...NOTE_FIELDS]),
  update: Object.freeze([...NOTE_FIELDS]),
  delete: Object.freeze([...DELETE_FIELDS]),
});
