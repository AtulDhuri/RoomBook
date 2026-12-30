import { isCanonicalDate } from "../rooms/room-validation";

export function financialYearForDate(date: string): string {
  if (!isCanonicalDate(date)) throw new Error("A canonical invoice date is required.");
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const start = month >= 4 ? year : year - 1;
  return `${start}-${String(start + 1).slice(-2)}`;
}

export function formatInvoiceNumber(financialYear: string, sequence: number): string {
  if (!/^\d{4}-\d{2}$/.test(financialYear) || !Number.isSafeInteger(sequence) || sequence < 1 || sequence > 999999) {
    throw new Error("The invoice number cannot be formatted.");
  }
  return `INV/${financialYear.slice(2)}/${String(sequence).padStart(6, "0")}`;
}
