/*
 * Room tax. The rate is chosen night by night from that night's room price.
 * Amounts are in paise, and each night is rounded half up on its own, so
 * totals stay exact when a stay is extended or shortened.
 *
 * Settings hold the current rule. Each booking keeps a copy of the rule in
 * force when it was made; bookings without one have no tax.
 */

export type TaxMode = "added" | "included";

export interface TaxRule {
  readonly mode: TaxMode | "none";
  readonly name: string;
  /** Percent in hundredths, so 5% is 500. */
  readonly rate: number;
  /** Nights priced at or below this many rupees are not taxed. 0 = off. */
  readonly freeUpTo: number;
  /** Nights priced above this many rupees use `highRate`. 0 = off. */
  readonly highAbove: number;
  readonly highRate: number;
}

/** Starting values for the settings form. Tax stays off until chosen. */
export const DEFAULT_TAX_RULE: TaxRule = Object.freeze({
  mode: "none",
  name: "GST",
  rate: 500,
  freeUpTo: 0,
  highAbove: 7500,
  highRate: 1800,
});

export function parseTaxRule(stored: unknown): TaxRule | null {
  if (typeof stored !== "string" || stored === "") {
    return null;
  }
  const rule = JSON.parse(stored) as TaxRule;
  const numbers = [rule.rate, rule.freeUpTo, rule.highAbove, rule.highRate];
  if (!numbers.every((value) => Number.isSafeInteger(value) && value >= 0)) {
    throw new Error("A stored tax rule is invalid.");
  }
  return rule;
}

export function nightTax(minorUnits: number, rule: TaxRule | null) {
  const none = { net: minorUnits, tax: 0, total: minorUnits, rate: 0 };
  if (rule === null || rule.mode === "none") {
    return none;
  }
  if (rule.freeUpTo > 0 && minorUnits <= rule.freeUpTo * 100) {
    return none;
  }
  const rate =
    rule.highAbove > 0 && minorUnits > rule.highAbove * 100
      ? rule.highRate
      : rule.rate;
  const base = rule.mode === "included" ? 10_000 + rate : 10_000;
  const tax = Math.floor((minorUnits * rate + base / 2) / base);
  return rule.mode === "included"
    ? { net: minorUnits - tax, tax, total: minorUnits, rate }
    : { net: minorUnits, tax, total: minorUnits + tax, rate };
}

export function stayTax(
  nightlyMinorUnits: readonly number[],
  rule: TaxRule | null,
) {
  return nightlyMinorUnits.reduce(
    (sum, value) => {
      const night = nightTax(value, rule);
      return {
        net: sum.net + night.net,
        tax: sum.tax + night.tax,
        total: sum.total + night.total,
      };
    },
    { net: 0, tax: 0, total: 0 },
  );
}
