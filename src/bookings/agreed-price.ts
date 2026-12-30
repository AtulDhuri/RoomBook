/*
 * One total agreed with the guest for the whole stay. It is what the guest
 * pays, tax included, so it is split into nightly prices that add up to it.
 */
import { TaxRule } from "../billing/tax";

export const MAX_AGREED_NIGHTLY_RUPEES = 100_000;

/** The rule kept on a booking whose tax is counted inside an agreed total. */
type AgreedTaxRule = TaxRule & {
  readonly standard?: Pick<TaxRule, "mode" | "highAbove">;
};

/**
 * Counts tax inside the price instead of adding it on top. The higher slab
 * starts where the lower-rate price including tax ends.
 */
export function inclusiveTaxRule(rule: TaxRule | null): TaxRule | null {
  if (rule === null || rule.mode !== "added") {
    return rule;
  }
  const inclusive: AgreedTaxRule = {
    ...rule,
    mode: "included",
    highAbove: Math.round((rule.highAbove * (10_000 + rule.rate)) / 10_000),
    standard: { mode: rule.mode, highAbove: rule.highAbove },
  };
  return inclusive;
}

/** The rule as it was before an agreed total, for standard prices again. */
export function standardTaxRule(rule: TaxRule | null): TaxRule | null {
  if (rule === null) {
    return null;
  }
  const { standard, ...rest } = rule as AgreedTaxRule;
  return standard === undefined ? rule : { ...rest, ...standard };
}

/**
 * Splits whole rupees in proportion to `weights`; leftover rupees go to the
 * first parts. The parts always add up to `total`.
 */
export function splitRupees(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((all, weight) => all + weight, 0);
  const parts = weights.map((weight) =>
    sum > 0 ? Math.floor((total * weight) / sum) : Math.floor(total / weights.length),
  );
  let left = total - parts.reduce((all, part) => all + part, 0);
  for (let index = 0; left > 0; index = (index + 1) % parts.length, left -= 1) {
    parts[index] += 1;
  }
  return parts;
}

export interface AgreedStay {
  /** Nightly prices in date order, as exact decimal strings. */
  readonly nights: readonly string[];
  /** Used for nights added later by extending the stay. */
  readonly nightlyRate: string;
  readonly total: string;
}

/** Null when the total cannot give every night between ₹1 and ₹1,00,000. */
export function agreedStay(totalRupees: number, nightCount: number): AgreedStay | null {
  if (
    !Number.isSafeInteger(totalRupees) ||
    totalRupees < nightCount ||
    totalRupees > nightCount * MAX_AGREED_NIGHTLY_RUPEES
  ) {
    return null;
  }
  return {
    nights: splitRupees(totalRupees, new Array<number>(nightCount).fill(1)).map(
      (rupees) => `${rupees}.00`,
    ),
    nightlyRate: `${Math.round(totalRupees / nightCount)}.00`,
    total: `${totalRupees}.00`,
  };
}
