/** Shared Room field validation used by the DTO and service boundaries. */

export const ROOM_NUMBER_MIN_CHARACTERS = 1;
export const ROOM_NUMBER_MAX_CHARACTERS = 20;
export const ROOM_TYPE_MAX_CHARACTERS = 60;
export const ROOM_CAPACITY_MIN = 1;
export const ROOM_CAPACITY_MAX = 20;
export const ROOM_RATE_MIN_MINOR_UNITS = 0;
export const ROOM_RATE_MAX_MINOR_UNITS = 999_999_999;

export const ROOM_STATUSES = ["active", "deactivated"] as const;
export type RoomStatus = (typeof ROOM_STATUSES)[number];

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const CANONICAL_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CAPACITY_PATTERN = /^[0-9]+$/;
const RATE_PATTERN = /^([0-9]+)(?:\.([0-9]{1,2}))?$/;
const CANONICAL_DATE_PATTERN = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

export interface ExactRoomRate {
  /** Integer minor units (for example 125050 for 1250.50). */
  readonly minorUnits: number;
  /** Canonical two-fractional-digit decimal string. */
  readonly normalized: string;
}

function codePointLength(value: string): number {
  return [...value].length;
}

function hasControlCharacters(value: string): boolean {
  return CONTROL_CHARACTERS.test(value);
}

export function normalizeRoomNumber(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function isRoomNumberValid(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }

  const length = codePointLength(value);
  return (
    length >= ROOM_NUMBER_MIN_CHARACTERS &&
    length <= ROOM_NUMBER_MAX_CHARACTERS &&
    !hasControlCharacters(value)
  );
}

/**
 * Returns null for an omitted or blank type, otherwise the trimmed value.
 * Non-string supplied values remain invalid and are rejected by the caller.
 */
export function normalizeRoomType(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }

  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function isRoomTypeValid(value: unknown): boolean {
  if (value === undefined || value === null) {
    return true;
  }

  if (typeof value !== "string") {
    return false;
  }

  return (
    codePointLength(value) <= ROOM_TYPE_MAX_CHARACTERS &&
    !hasControlCharacters(value)
  );
}

/**
 * Accepts only a decimal integer from 1 through 20. Fractional, exponent,
 * signed, and boolean forms are rejected.
 */
export function parseRoomCapacity(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) &&
      value >= ROOM_CAPACITY_MIN &&
      value <= ROOM_CAPACITY_MAX
      ? value
      : null;
  }

  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  if (!CAPACITY_PATTERN.test(trimmed)) {
    return null;
  }

  const parsed = Number(trimmed);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < ROOM_CAPACITY_MIN ||
    parsed > ROOM_CAPACITY_MAX
  ) {
    return null;
  }

  return parsed;
}

/**
 * Parses an exact decimal string into integer minor units without binary
 * floating-point arithmetic. Accepts up to two fractional digits and the
 * inclusive range 0.00 through 9,999,999.99.
 */
export function parseExactRoomRate(value: unknown): ExactRoomRate | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  const match = RATE_PATTERN.exec(trimmed);
  if (match === null) {
    return null;
  }

  const major = match[1].replace(/^0+(?=[0-9])/, "");
  const majorUnits = Number(major);
  if (!Number.isSafeInteger(majorUnits)) {
    return null;
  }

  const fraction = (match[2] ?? "").padEnd(2, "0");
  const minorUnits = majorUnits * 100 + Number(fraction);

  if (
    !Number.isSafeInteger(minorUnits) ||
    minorUnits < ROOM_RATE_MIN_MINOR_UNITS ||
    minorUnits > ROOM_RATE_MAX_MINOR_UNITS
  ) {
    return null;
  }

  return Object.freeze({
    minorUnits,
    normalized: `${majorUnits}.${fraction}`,
  });
}

export function isRoomStatus(value: unknown): value is RoomStatus {
  return value === "active" || value === "deactivated";
}

export function isRoomUuid(value: unknown): value is string {
  return typeof value === "string" && CANONICAL_UUID.test(value);
}

/**
 * Accepts only a real calendar date in canonical `YYYY-MM-DD` form.
 *
 * The fixed-width form also makes lexicographic comparison equivalent to
 * chronological comparison, which keeps half-open range checks exact.
 */
export function isCanonicalDate(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }

  const match = CANONICAL_DATE_PATTERN.exec(value);
  if (match === null) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1000 || month < 1 || month > 12 || day < 1) {
    return false;
  }

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}