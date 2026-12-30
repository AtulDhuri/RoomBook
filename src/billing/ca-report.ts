import { BadRequestException } from "@nestjs/common";
import { isCanonicalDate } from "../rooms/room-validation";

export interface CaReportPeriod {
  from: string;
  toExclusive: string;
  toInclusive: string;
  label: string;
}
const addDay = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);

export function parseCaReportPeriod(query: Record<string, unknown>, today: string): CaReportPeriod {
  const allowed = new Set(["from", "to", "month", "fy"]);
  for (const [key, value] of Object.entries(query)) {
    if (!allowed.has(key) || (typeof value !== "string" && value !== undefined))
      throw new BadRequestException("The report filters are invalid.");
  }
  const from = typeof query.from === "string" ? query.from : "";
  const to = typeof query.to === "string" ? query.to : "";
  const month = typeof query.month === "string" ? query.month : "";
  const fy = typeof query.fy === "string" ? query.fy : "";
  const modes = Number(Boolean(from || to)) + Number(Boolean(month)) + Number(Boolean(fy));
  if (modes > 1 || Boolean(from) !== Boolean(to))
    throw new BadRequestException("Choose one complete report period: date range, month, or financial year.");
  let start: string;
  let end: string;
  let label: string;
  if (month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new BadRequestException("The month is invalid.");
    const [year, number] = month.split("-").map(Number);
    start = `${month}-01`;
    end = lastDay(year, number);
    label = month;
  } else if (fy) {
    if (!/^\d{4}-\d{2}$/.test(fy) || Number(fy.slice(5)) !== (Number(fy.slice(0, 4)) + 1) % 100)
      throw new BadRequestException("The Indian financial year is invalid.");
    const year = Number(fy.slice(0, 4));
    start = `${year}-04-01`;
    end = `${year + 1}-03-31`;
    label = `FY ${fy}`;
  } else if (from && to) {
    if (!isCanonicalDate(from) || !isCanonicalDate(to) || from > to)
      throw new BadRequestException("The date range is invalid.");
    start = from;
    end = to;
    label = `${from} to ${to}`;
  } else {
    if (!isCanonicalDate(today)) throw new BadRequestException("The report date is invalid.");
    const year = Number(today.slice(0, 4));
    const monthNo = Number(today.slice(5, 7));
    const startYear = monthNo >= 4 ? year : year - 1;
    start = `${startYear}-04-01`;
    end = today;
    label = `FY ${startYear}-${String(startYear + 1).slice(-2)} to date`;
  }
  return { from: start, toInclusive: end, toExclusive: addDay(end), label };
}

export function kolkataBoundary(date: string): Date {
  return new Date(`${date}T00:00:00+05:30`);
}
export function spreadsheetSafeText(value: unknown): string {
  const text = value == null ? "" : String(value);
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}
