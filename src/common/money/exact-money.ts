/**
 * Exact money primitives.
 *
 * Money is held as a non-negative safe integer count of minor units and is
 * converted to and from strict decimal strings with at most two fractional
 * digits. No binary floating-point arithmetic is used for amounts: decimal
 * strings are split into integer parts, and percentage charges use BigInt.
 */

/** Largest DECIMAL(12,2) value, 9,999,999,999.99, in minor units. */
export const MAX_DECIMAL_12_2_MINOR_UNITS = 999_999_999_999;

/** 100.00 percent expressed in basis points. */
export const MAX_PERCENTAGE_BASIS_POINTS = 10_000;

const DECIMAL_PATTERN = /^([0-9]+)(?:\.([0-9]{1,2}))?$/;
const BASIS_POINTS_DENOMINATOR = 10_000n;
const HALF_BASIS_POINT_DENOMINATOR = 5_000n;

export interface ExactMoneyValue {
  /** Integer minor units (for example 125050 for 1250.50). */
  readonly minorUnits: number;
  /** Canonical two-fractional-digit decimal string. */
  readonly normalized: string;
}

/**
 * Parses a strict non-negative decimal string (digits with an optional
 * one-or-two-digit fraction; no sign, exponent, grouping, or whitespace)
 * into minor units. Returns null when the text is malformed or the value
 * exceeds `maxMinorUnits`.
 */
export function parseMinorUnits(
  value: unknown,
  maxMinorUnits: number = MAX_DECIMAL_12_2_MINOR_UNITS,
): number | null {
  if (typeof value !== "string") {
    return null;
  }

  const match = DECIMAL_PATTERN.exec(value);
  if (match === null) {
    return null;
  }

  const major = match[1].replace(/^0+(?=[0-9])/, "");
  // Reject before Number() so a long digit run cannot lose precision.
  if (major.length > 13) {
    return null;
  }

  const majorUnits = Number(major);
  const fraction = Number((match[2] ?? "").padEnd(2, "0"));
  const minorUnits = majorUnits * 100 + fraction;

  if (
    !Number.isSafeInteger(minorUnits) ||
    minorUnits < 0 ||
    minorUnits > maxMinorUnits
  ) {
    return null;
  }

  return minorUnits;
}

/**
 * Parses a non-negative DECIMAL(12,2) value, 0.00 through 9,999,999,999.99.
 * Use this for stored totals and charges; per-night and per-payment limits
 * are narrower and are enforced by their own validators.
 */
export function parseExactMoney(
  value: unknown,
  maxMinorUnits: number = MAX_DECIMAL_12_2_MINOR_UNITS,
): ExactMoneyValue | null {
  const minorUnits = parseMinorUnits(value, maxMinorUnits);

  return minorUnits === null
    ? null
    : Object.freeze({
        minorUnits,
        normalized: formatMinorUnits(minorUnits),
      });
}

/** Formats non-negative safe-integer minor units as `major.ff`. */
export function formatMinorUnits(minorUnits: number): string {
  if (!Number.isSafeInteger(minorUnits) || minorUnits < 0) {
    throw new RangeError("A money amount is outside the safe range.");
  }

  const major = Math.floor(minorUnits / 100);
  const fraction = String(minorUnits % 100).padStart(2, "0");
  return `${major}.${fraction}`;
}

/** Adds minor-unit amounts, rejecting any non-safe-integer result. */
export function addMinorUnits(...amounts: readonly number[]): number {
  let total = 0;

  for (const amount of amounts) {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new RangeError("A money amount is outside the safe range.");
    }

    total += amount;
    if (!Number.isSafeInteger(total)) {
      throw new RangeError("A money total is outside the safe range.");
    }
  }

  return total;
}

/** Returns -1, 0, or 1 as `left` is less than, equal to, or greater than `right`. */
export function compareMinorUnits(left: number, right: number): -1 | 0 | 1 {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Parses a two-decimal percentage string such as "12.50" into basis points
 * (1250). Returns null for malformed text or a value above 100.00.
 */
export function parsePercentageBasisPoints(value: unknown): number | null {
  return parseMinorUnits(value, MAX_PERCENTAGE_BASIS_POINTS);
}

/**
 * `floor((totalMinorUnits * basisPoints + 5,000) / 10,000)` using BigInt,
 * which rounds half up to one minor unit. The result is not capped.
 */
export function percentageChargeMinorUnits(
  totalMinorUnits: number,
  basisPoints: number,
): number {
  if (
    !Number.isSafeInteger(totalMinorUnits) ||
    totalMinorUnits < 0 ||
    !Number.isSafeInteger(basisPoints) ||
    basisPoints < 0
  ) {
    throw new RangeError("A percentage input is outside the safe range.");
  }

  const rounded =
    (BigInt(totalMinorUnits) * BigInt(basisPoints) +
      HALF_BASIS_POINT_DENOMINATOR) /
    BASIS_POINTS_DENOMINATOR;
  const result = Number(rounded);

  if (!Number.isSafeInteger(result)) {
    throw new RangeError("A percentage charge is outside the safe range.");
  }

  return result;
}

/** Caps a charge at the accommodation total. */
export function capChargeMinorUnits(
  chargeMinorUnits: number,
  totalMinorUnits: number,
): number {
  return Math.min(chargeMinorUnits, totalMinorUnits);
}

/** Namespace-style access matching the design's `ExactMoney` component. */
export const ExactMoney = Object.freeze({
  MAX_DECIMAL_12_2_MINOR_UNITS,
  parseMinorUnits,
  parse: parseExactMoney,
  format: formatMinorUnits,
  add: addMinorUnits,
  compare: compareMinorUnits,
  parsePercentageBasisPoints,
  percentageCharge: percentageChargeMinorUnits,
  capCharge: capChargeMinorUnits,
});
