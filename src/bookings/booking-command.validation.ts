import { isCanonicalDate, isRoomUuid } from "../rooms/room-validation";
import { BookingValidationError } from "./booking-creation.errors";
import type {
  BookingFieldIssue,
  CreateAdvanceBookingCommand,
  CreateWalkInBookingCommand,
} from "./booking-creation.models";

const MAX_STAY_NIGHTS = 366;
const MILLISECONDS_PER_DAY = 86_400_000;
const DATE_RULE = "must be a real calendar date in YYYY-MM-DD form";
const UUID_RULE = "must be a valid identifier";
const ADULT_COUNT_RULE = "must be a whole number of at least 1";
const CHILD_COUNT_RULE = "must be a whole number of at least 0";

export interface ValidatedBookingCommand {
  readonly guestId: string;
  readonly roomId: string;
  readonly policyId: string;
  readonly arrivalDate: string;
  readonly departureDate: string;
  readonly adultCount: number;
  readonly childCount: number;
  readonly nightCount: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveUuid(value: unknown, field: string, issues: BookingFieldIssue[]): string | null {
  if (!isRoomUuid(value)) {
    issues.push({ field, rule: UUID_RULE });
    return null;
  }

  return value.toLowerCase();
}

function resolveCount(
  value: unknown,
  field: string,
  minimum: number,
  rule: string,
  issues: BookingFieldIssue[],
): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum) {
    issues.push({ field, rule });
    return null;
  }

  return value;
}

function canonicalDateAsUtc(value: string): number {
  return Date.UTC(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10)));
}

export function validateStayDates(
  arrivalDate: string,
  departureDate: string,
  issues: BookingFieldIssue[],
): number | null {
  if (!isCanonicalDate(arrivalDate)) {
    issues.push({ field: "arrivalDate", rule: DATE_RULE });
  }
  if (!isCanonicalDate(departureDate)) {
    issues.push({ field: "departureDate", rule: DATE_RULE });
  }

  if (!isCanonicalDate(arrivalDate) || !isCanonicalDate(departureDate)) {
    return null;
  }

  if (departureDate <= arrivalDate) {
    issues.push({ field: "departureDate", rule: "must be after arrivalDate" });
    return null;
  }

  const nights = (canonicalDateAsUtc(departureDate) - canonicalDateAsUtc(arrivalDate)) / MILLISECONDS_PER_DAY;

  if (!Number.isSafeInteger(nights) || nights > MAX_STAY_NIGHTS) {
    issues.push({ field: "departureDate", rule: "stay must not exceed 366 nights" });
    return null;
  }

  return nights;
}

export function validateAdvanceCommand(
  command: CreateAdvanceBookingCommand,
  businessDate: string,
): ValidatedBookingCommand {
  const source: Record<string, unknown> = isRecord(command) ? command : {};
  const issues: BookingFieldIssue[] = [];
  const guestId = resolveUuid(source.guestId, "guestId", issues);
  const roomId = resolveUuid(source.roomId, "roomId", issues);
  const policyId = resolveUuid(source.cancellationPolicyId, "cancellationPolicyId", issues);
  const arrivalDate = isCanonicalDate(source.arrivalDate) ? source.arrivalDate : null;
  const departureDate = isCanonicalDate(source.departureDate) ? source.departureDate : null;

  if (arrivalDate === null) issues.push({ field: "arrivalDate", rule: DATE_RULE });
  if (departureDate === null) issues.push({ field: "departureDate", rule: DATE_RULE });

  const adultCount = resolveCount(source.adultCount, "adultCount", 1, ADULT_COUNT_RULE, issues);
  const childCount = resolveCount(source.childCount, "childCount", 0, CHILD_COUNT_RULE, issues);

  if (arrivalDate !== null && arrivalDate < businessDate) {
    issues.push({ field: "arrivalDate", rule: "must be on or after the business date" });
  }

  const nightCount =
    arrivalDate !== null && departureDate !== null ? validateStayDates(arrivalDate, departureDate, issues) : null;

  if (
    issues.length > 0 ||
    guestId === null ||
    roomId === null ||
    policyId === null ||
    arrivalDate === null ||
    departureDate === null ||
    adultCount === null ||
    childCount === null ||
    nightCount === null
  ) {
    throw new BookingValidationError(issues);
  }

  return { guestId, roomId, policyId, arrivalDate, departureDate, adultCount, childCount, nightCount };
}

export function validateWalkInCommand(
  command: CreateWalkInBookingCommand,
  businessDate: string,
): ValidatedBookingCommand {
  const source: Record<string, unknown> = isRecord(command) ? command : {};
  const issues: BookingFieldIssue[] = [];
  const guestId = resolveUuid(source.guestId, "guestId", issues);
  const roomId = resolveUuid(source.roomId, "roomId", issues);
  const policyId = resolveUuid(source.cancellationPolicyId, "cancellationPolicyId", issues);
  const departureDate = isCanonicalDate(source.departureDate) ? source.departureDate : null;

  if (departureDate === null) issues.push({ field: "departureDate", rule: DATE_RULE });

  const adultCount = resolveCount(source.adultCount, "adultCount", 1, ADULT_COUNT_RULE, issues);
  const childCount = resolveCount(source.childCount, "childCount", 0, CHILD_COUNT_RULE, issues);
  const nightCount = departureDate !== null ? validateStayDates(businessDate, departureDate, issues) : null;

  if (
    issues.length > 0 ||
    guestId === null ||
    roomId === null ||
    policyId === null ||
    departureDate === null ||
    adultCount === null ||
    childCount === null ||
    nightCount === null
  ) {
    throw new BookingValidationError(issues);
  }

  return {
    guestId,
    roomId,
    policyId,
    arrivalDate: businessDate,
    departureDate,
    adultCount,
    childCount,
    nightCount,
  };
}
