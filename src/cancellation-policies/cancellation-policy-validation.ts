/** Shared cancellation-policy field validation used by the DTO and service. */

export const CANCELLATION_POLICY_NAME_MIN_CHARACTERS = 1;
export const CANCELLATION_POLICY_NAME_MAX_CHARACTERS = 80;
export const CANCELLATION_POLICY_CUTOFF_MIN_DAYS = 0;
export const CANCELLATION_POLICY_CUTOFF_MAX_DAYS = 365;
export const CANCELLATION_POLICY_FIXED_MAX_MINOR_UNITS = 999_999_999;
export const CANCELLATION_POLICY_PERCENT_MAX_MINOR_UNITS = 10_000;

export const LATE_CHARGE_TYPES = ["none", "fixed", "percent"] as const;
export type LateChargeType = (typeof LATE_CHARGE_TYPES)[number];

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const CANONICAL_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INTEGER_PATTERN = /^[0-9]+$/;
const DECIMAL_PATTERN = /^([0-9]+)(?:\.([0-9]{1,2}))?$/;

export interface ExactPolicyAmount {
  /** Integer minor units (for example 10000 for 100.00). */
  readonly minorUnits: number;
  /** Canonical two-fractional-digit decimal string. */
  readonly normalized: string;
}

function codePointLength(value: string): number {
  return [...value].length;
}

export function normalizeCancellationPolicyName(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function isCancellationPolicyNameValid(
  value: unknown,
): value is string {
  if (typeof value !== "string") {
    return false;
  }

  const length = codePointLength(value);
  return (
    length >= CANCELLATION_POLICY_NAME_MIN_CHARACTERS &&
    length <= CANCELLATION_POLICY_NAME_MAX_CHARACTERS &&
    !CONTROL_CHARACTERS.test(value)
  );
}

/** Accepts only an unsigned decimal integer from 0 through 365. */
export function parseCutoffDays(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) &&
      value >= CANCELLATION_POLICY_CUTOFF_MIN_DAYS &&
      value <= CANCELLATION_POLICY_CUTOFF_MAX_DAYS
      ? value
      : null;
  }

  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  if (!INTEGER_PATTERN.test(trimmed)) {
    return null;
  }

  const parsed = Number(trimmed);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < CANCELLATION_POLICY_CUTOFF_MIN_DAYS ||
    parsed > CANCELLATION_POLICY_CUTOFF_MAX_DAYS
  ) {
    return null;
  }

  return parsed;
}

export function isLateChargeType(value: unknown): value is LateChargeType {
  return (
    value === "none" || value === "fixed" || value === "percent"
  );
}

/**
 * Parses an exact decimal string into integer minor units without binary
 * floating-point arithmetic. Leading zeroes are canonicalized and at most
 * two fractional digits are accepted.
 */
export function parseExactPolicyAmount(
  value: unknown,
): ExactPolicyAmount | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  const match = DECIMAL_PATTERN.exec(trimmed);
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

  if (!Number.isSafeInteger(minorUnits) || minorUnits < 0) {
    return null;
  }

  return Object.freeze({
    minorUnits,
    normalized: `${majorUnits}.${fraction}`,
  });
}

/**
 * Validates the type-specific late-charge value and returns its canonical
 * decimal string. `none` requires a blank or zero value and stores 0.00.
 */
export function parseLateChargeValue(
  type: LateChargeType,
  value: unknown,
): string | null {
  if (type === "none") {
    if (value === undefined || value === null) {
      return "0.00";
    }

    if (typeof value === "string" && value.trim().length === 0) {
      return "0.00";
    }

    const amount = parseExactPolicyAmount(value);
    return amount !== null && amount.minorUnits === 0
      ? "0.00"
      : null;
  }

  const amount = parseExactPolicyAmount(value);
  if (amount === null) {
    return null;
  }

  const maximum =
    type === "fixed"
      ? CANCELLATION_POLICY_FIXED_MAX_MINOR_UNITS
      : CANCELLATION_POLICY_PERCENT_MAX_MINOR_UNITS;

  return amount.minorUnits <= maximum ? amount.normalized : null;
}

export function isCancellationPolicyUuid(
  value: unknown,
): value is string {
  return typeof value === "string" && CANONICAL_UUID.test(value);
}