import { BadRequestException } from "@nestjs/common";
import { isPhoneNumber } from "../common/phone";
import { DEFAULT_TAX_RULE, TaxRule } from "./tax";

export interface HotelDetails {
  readonly hotelName: string;
  readonly hotelAddress: string;
  readonly hotelPhone: string;
  readonly hotelEmail: string;
  readonly hotelTaxId: string;
  /** Six-digit Service Accounting Code captured on new invoices. */
  readonly accommodationSacCode: string;
  readonly billNote: string;
  /** JSON of the tax rule. */
  readonly taxRule: string;
}

type TextField = Exclude<keyof HotelDetails, "taxRule">;
const FIELDS: readonly [TextField, string, number][] = [
  ["hotelName", "hotel name", 120],
  ["hotelAddress", "address", 500],
  ["hotelPhone", "phone number", 30],
  ["hotelEmail", "email", 254],
  ["hotelTaxId", "GST number", 30],
  ["accommodationSacCode", "accommodation SAC code", 6],
  ["billNote", "bill message", 300],
];
const TAX_FIELDS = [
  "taxMode",
  "taxName",
  "taxPercent",
  "taxFreeUpTo",
  "taxHighAbove",
  "taxHighPercent",
];
const ALLOWED = new Set<string>([
  "_csrf",
  ...TAX_FIELDS,
  ...FIELDS.map(([name]) => name),
]);
// Line breaks are kept for the address; other control characters are not.
const CONTROL = /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f]/;

/** Parses the hotel details form with a strict field allowlist. */
export function parseHotelDetails(body: unknown): HotelDetails {
  const source = (
    typeof body === "object" && body !== null ? body : {}
  ) as Record<string, unknown>;
  const errors: { field: string; message: string }[] = [];
  if (Object.keys(source).some((key) => !ALLOWED.has(key))) {
    errors.push({ field: "form", message: "Reload the page and try again." });
  }

  const values = {} as Record<TextField, string>;
  for (const [name, label, max] of FIELDS) {
    const raw = source[name] ?? "";
    const value =
      typeof raw === "string" ? raw.replace(/\r\n/g, "\n").trim() : null;
    if (value === null || CONTROL.test(value)) {
      errors.push({ field: name, message: `Check the ${label}.` });
    } else if ([...value].length > max) {
      errors.push({ field: name, message: `The ${label} is too long.` });
    }
    values[name] = value ?? "";
  }
  if (!values.hotelName) {
    errors.push({ field: "hotelName", message: "Enter the hotel name." });
  }
  // The hotel may list several numbers, separated by commas or slashes.
  if (values.hotelPhone && !values.hotelPhone.split(/[,/]/).every(isPhoneNumber)) {
    errors.push({
      field: "hotelPhone",
      message: "Use 10 to 12 digits per number. Separate numbers with a comma.",
    });
  }
  if (values.hotelEmail && !/^[^\s@]+@[^\s@]+$/.test(values.hotelEmail)) {
    errors.push({
      field: "hotelEmail",
      message: "Enter a correct email, like name@example.com.",
    });
  }
  if (!/^\d{6}$/.test(values.accommodationSacCode)) {
    errors.push({
      field: "accommodationSacCode",
      message: "Enter a 6-digit accommodation SAC code, like 996311.",
    });
  }

  const taxRule = parseTaxFields(source, errors);

  if (errors.length > 0) {
    throw new BadRequestException({
      statusCode: 400,
      message: "Check the hotel details.",
      fieldErrors: errors,
    });
  }
  return { ...values, taxRule: JSON.stringify(taxRule) };
}

function parseTaxFields(
  source: Record<string, unknown>,
  errors: { field: string; message: string }[],
): TaxRule {
  const text = (name: string): string =>
    typeof source[name] === "string" ? (source[name] as string).trim() : "";
  const mode = text("taxMode") || "none";
  if (mode !== "none" && mode !== "added" && mode !== "included") {
    errors.push({ field: "taxMode", message: "Choose how tax works." });
  }
  const name = text("taxName") || DEFAULT_TAX_RULE.name;
  if ([...name].length > 20 || CONTROL.test(name)) {
    errors.push({ field: "taxName", message: "The tax name is too long." });
  }
  // Percent in hundredths, from "5" or "12.5".
  const percent = (field: string, fallback: number): number => {
    const value = text(field);
    if (value === "") {
      return fallback;
    }
    if (!/^\d{1,2}(\.\d{1,2})?$/.test(value)) {
      errors.push({ field, message: "Enter a percent, like 5." });
      return fallback;
    }
    return Math.round(Number(value) * 100);
  };
  const rupees = (field: string): number => {
    const value = text(field);
    if (value !== "" && !/^\d{1,7}$/.test(value)) {
      errors.push({ field, message: "Enter rupees as a number, like 7500." });
      return 0;
    }
    return Number(value);
  };

  return {
    mode: mode as TaxRule["mode"],
    name,
    rate: percent("taxPercent", DEFAULT_TAX_RULE.rate),
    freeUpTo: rupees("taxFreeUpTo"),
    highAbove: rupees("taxHighAbove"),
    highRate: percent("taxHighPercent", DEFAULT_TAX_RULE.highRate),
  };
}
