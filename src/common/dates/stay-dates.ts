/**
 * Stay-date primitives over canonical `YYYY-MM-DD` strings.
 *
 * A Stay_Interval is half open: `[arrival, departure)`. A Night is the
 * calendar date `d` with `arrival <= d < departure`. Canonical dates compare
 * correctly as strings, so comparisons never involve the host time zone.
 */

import {
  formatDisplayDate,
  parseCanonicalDateParts,
} from "./date-display";

export const MAX_STAY_NIGHTS = 366;

const MILLISECONDS_PER_DAY = 86_400_000;

export type StayIntervalIssue =
  | "invalid_arrival"
  | "invalid_departure"
  | "departure_not_after_arrival"
  | "exceeds_max_nights";

export type StayIntervalResult =
  | { readonly valid: true; readonly nights: number }
  | { readonly valid: false; readonly issue: StayIntervalIssue };

/** Accepts only a real calendar date in strict `YYYY-MM-DD` form. */
export function isCanonicalDate(value: unknown): value is string {
  return parseCanonicalDateParts(value) !== null;
}

function toUtcMilliseconds(canonicalDate: string): number {
  const parts = parseCanonicalDateParts(canonicalDate);
  if (parts === null) {
    throw new RangeError("A stay date must be a canonical YYYY-MM-DD date.");
  }

  return Date.UTC(parts.year, parts.month - 1, parts.day);
}

/** Adds whole days (negative to subtract) using UTC calendar arithmetic. */
export function addDays(canonicalDate: string, days: number): string {
  if (!Number.isSafeInteger(days)) {
    throw new RangeError("A day offset must be a safe integer.");
  }

  const result = new Date(
    toUtcMilliseconds(canonicalDate) + days * MILLISECONDS_PER_DAY,
  );
  if (!Number.isFinite(result.getTime())) {
    throw new RangeError("A stay date is outside the supported range.");
  }

  return result.toISOString().slice(0, 10);
}

/** Calendar-day difference `later - earlier`; negative when `later` is first. */
export function daysBetween(earlier: string, later: string): number {
  return Math.round(
    (toUtcMilliseconds(later) - toUtcMilliseconds(earlier)) /
      MILLISECONDS_PER_DAY,
  );
}

/** Compares canonical dates chronologically. */
export function compareDates(left: string, right: string): -1 | 0 | 1 {
  toUtcMilliseconds(left);
  toUtcMilliseconds(right);
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Validates a half-open stay: both dates canonical, departure after arrival,
 * and at most 366 Nights. Returns the Night count when valid.
 */
export function validateStayInterval(
  arrivalDate: unknown,
  departureDate: unknown,
): StayIntervalResult {
  if (!isCanonicalDate(arrivalDate)) {
    return { valid: false, issue: "invalid_arrival" };
  }
  if (!isCanonicalDate(departureDate)) {
    return { valid: false, issue: "invalid_departure" };
  }
  if (departureDate <= arrivalDate) {
    return { valid: false, issue: "departure_not_after_arrival" };
  }

  const nights = daysBetween(arrivalDate, departureDate);
  if (nights > MAX_STAY_NIGHTS) {
    return { valid: false, issue: "exceeds_max_nights" };
  }

  return { valid: true, nights };
}

/** Lists the Night dates in `[arrivalDate, departureDate)`. */
export function enumerateNights(
  arrivalDate: string,
  departureDate: string,
): string[] {
  const result = validateStayInterval(arrivalDate, departureDate);
  if (!result.valid) {
    throw new RangeError(`Invalid stay interval: ${result.issue}.`);
  }

  const nights: string[] = [];
  for (let index = 0; index < result.nights; index += 1) {
    nights.push(addDays(arrivalDate, index));
  }

  return nights;
}

/**
 * Half-open overlap: `aStart < bEnd AND aEnd > bStart`. Intervals that only
 * touch at a departure/arrival date do not overlap.
 */
export function intervalsOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  return aStart < bEnd && aEnd > bStart;
}

/** True when one interval ends on the date the other starts. */
export function intervalsAdjacent(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  return aEnd === bStart || bEnd === aStart;
}

/** True when Night `date` satisfies `start <= date < end`. */
export function intervalContainsNight(
  start: string,
  end: string,
  date: string,
): boolean {
  return start <= date && date < end;
}

/** True when `date` is on or after the Business_Date. */
export function isOnOrAfterBusinessDate(
  date: string,
  businessDate: string,
): boolean {
  return compareDates(date, businessDate) >= 0;
}

/** Namespace-style access matching the design's `StayDates` component. */
export const StayDates = Object.freeze({
  MAX_STAY_NIGHTS,
  isCanonicalDate,
  addDays,
  daysBetween,
  compare: compareDates,
  validateInterval: validateStayInterval,
  enumerateNights,
  overlap: intervalsOverlap,
  adjacent: intervalsAdjacent,
  containsNight: intervalContainsNight,
  isOnOrAfterBusinessDate,
  formatDisplayDate,
});
