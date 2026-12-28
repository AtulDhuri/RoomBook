/**
 * Staff-facing Phase 2 date formatting: `DD/MMM/YYYY` and
 * `DD/MMM/YYYY HH:mm` in Asia/Kolkata, using Intl.DateTimeFormat.formatToParts.
 * Canonical `YYYY-MM-DD` values are never shifted by the host time zone.
 */

export const DATE_DISPLAY_TIME_ZONE = "Asia/Kolkata";
export const DATE_DISPLAY_ZONE_LABEL = "IST";

const ENGLISH_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const CANONICAL_DATE_PATTERN = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

export interface CalendarDateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

const DISPLAY_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: DATE_DISPLAY_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Reads a real calendar date in canonical `YYYY-MM-DD` form, else null. */
export function parseCanonicalDateParts(
  value: unknown,
): CalendarDateParts | null {
  if (typeof value !== "string") {
    return null;
  }

  const match = CANONICAL_DATE_PATTERN.exec(value);
  if (match === null) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1000 || month < 1 || month > 12 || day < 1) {
    return null;
  }

  if (day > new Date(Date.UTC(year, month, 0)).getUTCDate()) {
    return null;
  }

  return { year, month, day };
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, "0");
}

function assemble(parts: CalendarDateParts): string {
  return `${pad(parts.day)}/${ENGLISH_MONTHS[parts.month - 1]}/${pad(parts.year, 4)}`;
}

function zonedParts(
  instant: Date,
): (CalendarDateParts & { hour: number; minute: number }) | null {
  if (!(instant instanceof Date) || !Number.isFinite(instant.getTime())) {
    return null;
  }

  const values: Record<string, number> = {};
  for (const part of DISPLAY_FORMATTER.formatToParts(instant)) {
    if (
      part.type === "year" ||
      part.type === "month" ||
      part.type === "day" ||
      part.type === "hour" ||
      part.type === "minute"
    ) {
      values[part.type] = Number(part.value);
    }
  }

  const { year, month, day, hour, minute } = values;
  if (
    ![year, month, day, hour, minute].every(Number.isInteger) ||
    month < 1 ||
    month > 12
  ) {
    return null;
  }

  return { year, month, day, hour: hour === 24 ? 0 : hour, minute };
}

/**
 * Formats a validated canonical `YYYY-MM-DD` date as `DD/MMM/YYYY`
 * (for example `26/Dec/2026`). The calendar parts are placed on a midday UTC
 * instant before the Asia/Kolkata conversion so the date cannot move.
 *
 * @throws RangeError when the value is not a real canonical date.
 */
export function formatDisplayDate(canonicalDate: string): string {
  const parts = parseCanonicalDateParts(canonicalDate);
  if (parts === null) {
    throw new RangeError("A display date must be a canonical YYYY-MM-DD date.");
  }

  const midday = new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day, 12, 0, 0),
  );
  const zoned = zonedParts(midday);
  if (zoned === null) {
    throw new RangeError("A display date could not be formatted.");
  }

  return assemble(zoned);
}

/**
 * Formats a server-supplied UTC instant as `DD/MMM/YYYY HH:mm` in
 * Asia/Kolkata, with an optional ` IST` suffix.
 *
 * @throws RangeError when the instant is not a valid Date.
 */
export function formatDisplayDateTime(
  instant: Date,
  options: { readonly includeZoneLabel?: boolean } = {},
): string {
  const zoned = zonedParts(instant);
  if (zoned === null) {
    throw new RangeError("A display instant must be a valid Date.");
  }

  const text = `${assemble(zoned)} ${pad(zoned.hour)}:${pad(zoned.minute)}`;
  return options.includeZoneLabel === true
    ? `${text} ${DATE_DISPLAY_ZONE_LABEL}`
    : text;
}

export const DateDisplay = Object.freeze({
  formatDate: formatDisplayDate,
  formatDateTime: formatDisplayDateTime,
});
