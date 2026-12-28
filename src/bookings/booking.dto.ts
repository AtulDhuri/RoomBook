import { BadRequestException } from "@nestjs/common";

import { BOOKING_STATUSES, BookingStatus } from "./booking.entity";
import { isCanonicalDate, isRoomUuid } from "../rooms/room-validation";

export interface BookingRequestIssue {
  readonly field: string;
  readonly rule: string;
}

/** HTTP 400 for malformed availability, Booking, or filter input. */
export class BookingRequestValidationError extends BadRequestException {
  readonly code = "BOOKING_INVALID";
  readonly issues: readonly BookingRequestIssue[];

  constructor(issues: readonly BookingRequestIssue[]) {
    const fieldErrors = issues.map((issue) => ({
      field: issue.field,
      message: issue.rule,
    }));

    super({
      statusCode: 400,
      error: "Bad Request",
      code: "BOOKING_INVALID",
      message: "Check the highlighted fields and try again.",
      fieldErrors,
      issues,
    });

    this.name = "BookingRequestValidationError";
    this.issues = Object.freeze([...issues]);
  }
}

export interface AvailabilityQueryDto {
  readonly arrivalDate: string;
  readonly departureDate: string;
  readonly occupants: number;
}

export interface BookingListQueryDto {
  readonly arrivalDate?: string;
  readonly status?: BookingStatus;
  readonly reference?: string;
}

export interface CreateAdvanceBookingDto {
  readonly guestId: string;
  readonly roomIds: readonly string[];
  readonly arrivalDate: string;
  readonly departureDate: string;
  readonly adultCount: number;
  readonly childCount: number;
  readonly cancellationPolicyId: string;
}

export interface CreateWalkInBookingDto {
  readonly guestId: string;
  readonly roomIds: readonly string[];
  readonly departureDate: string;
  readonly adultCount: number;
  readonly childCount: number;
  readonly cancellationPolicyId: string;
}

const DATE_RULE = "Enter a real calendar date in YYYY-MM-DD form.";
const UUID_RULE = "Choose a valid record.";
const ADULT_COUNT_RULE = "Enter a whole number of adults from 1 through 20.";
const CHILD_COUNT_RULE = "Enter a whole number of children from 0 through 19.";
const OCCUPANTS_RULE = "Enter a whole number of occupants from 1 through 20.";
const STATUS_RULE = `Choose ${BOOKING_STATUSES.join(", ")}.`;
const REFERENCE_RULE = "Enter a booking reference of at most 24 characters.";
const ACTION_RULE = "Choose an available form action.";
const UNKNOWN_FIELD_RULE =
  "Remove fields that are not part of this form and try again.";

const AVAILABILITY_FIELDS = new Set([
  "arrivalDate",
  "departureDate",
  "occupants",
]);
const LIST_FIELDS = new Set(["arrivalDate", "status", "reference"]);
const ADVANCE_FIELDS = new Set([
  "_csrf",
  "intent",
  "action",
  "guestId",
  "roomId",
  "arrivalDate",
  "departureDate",
  "adultCount",
  "childCount",
  "cancellationPolicyId",
]);
const WALK_IN_FIELDS = new Set([
  "_csrf",
  "intent",
  "action",
  "guestId",
  "roomId",
  "departureDate",
  "adultCount",
  "childCount",
  "cancellationPolicyId",
]);
const ADVANCE_ACTIONS = new Set(["create", "save"]);
const WALK_IN_ACTIONS = new Set(["create", "save"]);

const MAX_STAY_NIGHTS = 366;
const MAX_OCCUPANTS = 20;
const MILLISECONDS_PER_DAY = 86_400_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(source: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(source, key);
}

function rejectUnknownFields(
  source: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  issues: BookingRequestIssue[],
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

function requireRecord(body: unknown): Record<string, unknown> {
  if (!isRecord(body)) {
    throw new BookingRequestValidationError([
      { field: "form", rule: "Submit the form again." },
    ]);
  }

  return body;
}

function requireString(
  source: Record<string, unknown>,
  key: string,
  rule: string,
  issues: BookingRequestIssue[],
): string | undefined {
  if (!hasOwn(source, key)) {
    issues.push({ field: key, rule });
    return undefined;
  }

  const value = source[key];
  if (typeof value !== "string") {
    issues.push({ field: key, rule });
    return undefined;
  }

  return value;
}

function optionalString(
  source: Record<string, unknown>,
  key: string,
  rule: string,
  issues: BookingRequestIssue[],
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
  issues: BookingRequestIssue[],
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

  if (!allowed.has(first)) {
    issues.push({ field: "intent", rule: ACTION_RULE });
  }
}

function parseUuid(
  source: Record<string, unknown>,
  key: string,
  issues: BookingRequestIssue[],
): string | null {
  const value = requireString(source, key, UUID_RULE, issues);
  if (value === undefined) {
    return null;
  }

  if (!isRoomUuid(value)) {
    issues.push({ field: key, rule: UUID_RULE });
    return null;
  }

  return value.toLowerCase();
}

const MAX_ROOMS_PER_REQUEST = 10;

/** One `roomId` field, or one per selected room card. */
function parseRoomIds(
  source: Record<string, unknown>,
  issues: BookingRequestIssue[],
): string[] {
  const raw = hasOwn(source, "roomId") ? source.roomId : undefined;
  const values = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  if (values.length === 0) {
    issues.push({ field: "roomId", rule: "Choose at least one room." });
    return [];
  }
  if (values.length > MAX_ROOMS_PER_REQUEST) {
    issues.push({ field: "roomId", rule: "Choose no more than 10 rooms." });
    return [];
  }
  if (!values.every((value) => isRoomUuid(value))) {
    issues.push({ field: "roomId", rule: UUID_RULE });
    return [];
  }
  return [...new Set((values as string[]).map((value) => value.toLowerCase()))];
}

/** Every room is its own booking and needs at least one adult. */
function validateAdultsPerRoom(
  roomIds: readonly string[],
  adultCount: number | null,
  issues: BookingRequestIssue[],
): void {
  if (adultCount !== null && roomIds.length > adultCount) {
    issues.push({
      field: "adultCount",
      rule: "Each room needs at least one adult. Add adults or choose fewer rooms.",
    });
  }
}

function parseDate(
  source: Record<string, unknown>,
  key: string,
  issues: BookingRequestIssue[],
  required: boolean,
): string | null {
  const value = required
    ? requireString(source, key, DATE_RULE, issues)
    : optionalString(source, key, DATE_RULE, issues);

  if (value === undefined) {
    return null;
  }

  if (!isCanonicalDate(value)) {
    issues.push({ field: key, rule: DATE_RULE });
    return null;
  }

  return value;
}

function parseCount(
  source: Record<string, unknown>,
  key: string,
  minimum: number,
  maximum: number,
  rule: string,
  issues: BookingRequestIssue[],
): number | null {
  const value = requireString(source, key, rule, issues);
  if (value === undefined) {
    return null;
  }

  const trimmed = value.trim();
  if (!/^[0-9]+$/.test(trimmed)) {
    issues.push({ field: key, rule });
    return null;
  }

  const parsed = Number(trimmed);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < minimum ||
    parsed > maximum
  ) {
    issues.push({ field: key, rule });
    return null;
  }

  return parsed;
}

function validateStayDates(
  arrivalDate: string | null,
  departureDate: string | null,
  issues: BookingRequestIssue[],
): void {
  if (arrivalDate === null || departureDate === null) {
    return;
  }

  if (departureDate <= arrivalDate) {
    issues.push({
      field: "departureDate",
      rule: "Departure must be after arrival.",
    });
    return;
  }

  const arrival = Date.UTC(
    Number(arrivalDate.slice(0, 4)),
    Number(arrivalDate.slice(5, 7)) - 1,
    Number(arrivalDate.slice(8, 10)),
  );
  const departure = Date.UTC(
    Number(departureDate.slice(0, 4)),
    Number(departureDate.slice(5, 7)) - 1,
    Number(departureDate.slice(8, 10)),
  );
  const nights = (departure - arrival) / MILLISECONDS_PER_DAY;

  if (!Number.isSafeInteger(nights) || nights > MAX_STAY_NIGHTS) {
    issues.push({
      field: "departureDate",
      rule: "A stay must not exceed 366 nights.",
    });
  }
}

function validateOccupantTotal(
  adultCount: number | null,
  childCount: number | null,
  issues: BookingRequestIssue[],
): void {
  if (
    adultCount !== null &&
    childCount !== null &&
    adultCount + childCount > MAX_OCCUPANTS
  ) {
    issues.push({
      field: "childCount",
      rule: "The combined adult and child count must not exceed 20.",
    });
  }
}

function throwIfInvalid(issues: readonly BookingRequestIssue[]): void {
  if (issues.length > 0) {
    throw new BookingRequestValidationError(issues);
  }
}

/** Parses the read-only availability form query. */
export function parseAvailabilityQuery(
  query: unknown,
): AvailabilityQueryDto {
  const source = requireRecord(query);
  const issues: BookingRequestIssue[] = [];
  rejectUnknownFields(source, AVAILABILITY_FIELDS, issues);

  const arrivalDate = parseDate(source, "arrivalDate", issues, true);
  const departureDate = parseDate(
    source,
    "departureDate",
    issues,
    true,
  );
  const occupants = parseCount(
    source,
    "occupants",
    1,
    MAX_OCCUPANTS,
    OCCUPANTS_RULE,
    issues,
  );

  validateStayDates(arrivalDate, departureDate, issues);
  throwIfInvalid(issues);

  return Object.freeze({
    arrivalDate: arrivalDate as string,
    departureDate: departureDate as string,
    occupants: occupants as number,
  });
}

/** Parses the optional Booking list filters. Blank filters mean no filter. */
export function parseBookingListQuery(
  query: unknown,
): BookingListQueryDto {
  const source = requireRecord(query);
  const issues: BookingRequestIssue[] = [];
  rejectUnknownFields(source, LIST_FIELDS, issues);

  const filters: {
    arrivalDate?: string;
    status?: BookingStatus;
    reference?: string;
  } = {};

  if (hasOwn(source, "arrivalDate")) {
    const raw = optionalString(
      source,
      "arrivalDate",
      DATE_RULE,
      issues,
    );

    if (raw !== undefined && raw.trim().length > 0) {
      if (!isCanonicalDate(raw)) {
        issues.push({ field: "arrivalDate", rule: DATE_RULE });
      } else {
        filters.arrivalDate = raw;
      }
    }
  }

  if (hasOwn(source, "status")) {
    const raw = optionalString(source, "status", STATUS_RULE, issues);

    if (raw !== undefined && raw.trim().length > 0) {
      if (!(BOOKING_STATUSES as readonly string[]).includes(raw)) {
        issues.push({ field: "status", rule: STATUS_RULE });
      } else {
        filters.status = raw as BookingStatus;
      }
    }
  }

  if (hasOwn(source, "reference")) {
    const raw = optionalString(
      source,
      "reference",
      REFERENCE_RULE,
      issues,
    );

    if (raw !== undefined) {
      const reference = raw.trim();
      if (reference.length > 0) {
        if ([...reference].length > 24) {
          issues.push({ field: "reference", rule: REFERENCE_RULE });
        } else {
          filters.reference = reference;
        }
      }
    }
  }

  throwIfInvalid(issues);
  return Object.freeze(filters);
}

/** Parses the advance Booking form with a strict field allowlist. */
export function parseCreateAdvanceBookingDto(
  body: unknown,
): CreateAdvanceBookingDto {
  const source = requireRecord(body);
  const issues: BookingRequestIssue[] = [];
  rejectUnknownFields(source, ADVANCE_FIELDS, issues);
  readAction(source, ADVANCE_ACTIONS, issues);

  const guestId = parseUuid(source, "guestId", issues);
  const roomIds = parseRoomIds(source, issues);
  const cancellationPolicyId = parseUuid(
    source,
    "cancellationPolicyId",
    issues,
  );
  const arrivalDate = parseDate(source, "arrivalDate", issues, true);
  const departureDate = parseDate(
    source,
    "departureDate",
    issues,
    true,
  );
  const adultCount = parseCount(
    source,
    "adultCount",
    1,
    MAX_OCCUPANTS,
    ADULT_COUNT_RULE,
    issues,
  );
  const childCount = parseCount(
    source,
    "childCount",
    0,
    MAX_OCCUPANTS - 1,
    CHILD_COUNT_RULE,
    issues,
  );

  validateStayDates(arrivalDate, departureDate, issues);
  validateOccupantTotal(adultCount, childCount, issues);
  validateAdultsPerRoom(roomIds, adultCount, issues);
  throwIfInvalid(issues);

  return Object.freeze({
    guestId: guestId as string,
    roomIds,
    arrivalDate: arrivalDate as string,
    departureDate: departureDate as string,
    adultCount: adultCount as number,
    childCount: childCount as number,
    cancellationPolicyId: cancellationPolicyId as string,
  });
}

/** Parses the walk-in form. Arrival is always the server Business_Date. */
export function parseCreateWalkInBookingDto(
  body: unknown,
): CreateWalkInBookingDto {
  const source = requireRecord(body);
  const issues: BookingRequestIssue[] = [];
  rejectUnknownFields(source, WALK_IN_FIELDS, issues);
  readAction(source, WALK_IN_ACTIONS, issues);

  const guestId = parseUuid(source, "guestId", issues);
  const roomIds = parseRoomIds(source, issues);
  const cancellationPolicyId = parseUuid(
    source,
    "cancellationPolicyId",
    issues,
  );
  const departureDate = parseDate(
    source,
    "departureDate",
    issues,
    true,
  );
  const adultCount = parseCount(
    source,
    "adultCount",
    1,
    MAX_OCCUPANTS,
    ADULT_COUNT_RULE,
    issues,
  );
  const childCount = parseCount(
    source,
    "childCount",
    0,
    MAX_OCCUPANTS - 1,
    CHILD_COUNT_RULE,
    issues,
  );

  validateOccupantTotal(adultCount, childCount, issues);
  validateAdultsPerRoom(roomIds, adultCount, issues);
  throwIfInvalid(issues);

  return Object.freeze({
    guestId: guestId as string,
    roomIds,
    departureDate: departureDate as string,
    adultCount: adultCount as number,
    childCount: childCount as number,
    cancellationPolicyId: cancellationPolicyId as string,
  });
}

/** Rejects a malformed Booking route identifier before any lookup. */
export function parseBookingId(value: unknown): string {
  if (!isRoomUuid(value)) {
    throw new BookingRequestValidationError([
      { field: "id", rule: "Choose a valid booking." },
    ]);
  }

  return value.toLowerCase();
}

export const parseAvailabilityQueryDto = parseAvailabilityQuery;
export const parseAdvanceBookingDto = parseCreateAdvanceBookingDto;
export const parseCreateBookingDto = parseCreateAdvanceBookingDto;
export const parseWalkInBookingDto = parseCreateWalkInBookingDto;
export const parseBookingFilters = parseBookingListQuery;
export const parseBookingListFilters = parseBookingListQuery;

export type AvailabilityQuery = AvailabilityQueryDto;
export type AdvanceBookingDto = CreateAdvanceBookingDto;
export type WalkInBookingDto = CreateWalkInBookingDto;
export type BookingListFilters = BookingListQueryDto;

export { isRoomUuid as isBookingUuid } from "../rooms/room-validation";