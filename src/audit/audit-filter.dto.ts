import { BadRequestException } from "@nestjs/common";

import {
  AuditActionValue,
  AuditEventFilter,
  AuditOutcomeValue,
  isAuditActionValue,
  isAuditOutcomeValue,
} from "./audit.service";

/** Query fields accepted by GET /activity-log. No other field is accepted. */
export const AUDIT_FILTER_QUERY_FIELDS = [
  "from",
  "to",
  "actor",
  "action",
  "outcome",
] as const;

export type AuditFilterQueryField =
  (typeof AUDIT_FILTER_QUERY_FIELDS)[number];

/** Stored actor/login identifiers are bounded by the audit column length. */
export const AUDIT_FILTER_ACTOR_MAX_CHARACTERS = 254;

const AUDIT_FILTER_FIELD_SET = new Set<string>(AUDIT_FILTER_QUERY_FIELDS);
const UTC_CALENDAR_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const UNICODE_CONTROL_CHARACTER_PATTERN = /\p{Cc}/u;

/** Field-level validation issue. Supplied values are never echoed. */
export interface AuditFilterFieldIssue {
  readonly field: string;
  readonly rule: string;
}

/** HTTP 400 for malformed or non-allowlisted audit filter input. */
export class AuditFilterValidationError extends BadRequestException {
  readonly code = "AUDIT_FILTER_INVALID";
  readonly issues: readonly AuditFilterFieldIssue[];

  constructor(issues: readonly AuditFilterFieldIssue[]) {
    super({
      statusCode: 400,
      code: "AUDIT_FILTER_INVALID",
      message: "Check the audit filters and try again.",
      issues,
    });
    this.name = "AuditFilterValidationError";
    this.issues = issues;
  }
}

/**
 * Typed, validated audit filter DTO.
 *
 * The controller accepts only the explicit query allowlist, converts UTC
 * calendar dates into canonical inclusive bounds, and rejects non-allowlisted
 * action/outcome values before any repository work.
 */
export class AuditEventFilterDto implements AuditEventFilter {
  readonly from?: Date;
  readonly to?: Date;
  readonly actor?: string;
  readonly action?: AuditActionValue;
  readonly outcome?: AuditOutcomeValue;

  private constructor(filter: AuditEventFilter) {
    if (filter.from !== undefined) {
      this.from = filter.from;
    }
    if (filter.to !== undefined) {
      this.to = filter.to;
    }
    if (filter.actor !== undefined) {
      this.actor = filter.actor;
    }
    if (filter.action !== undefined) {
      this.action = filter.action;
    }
    if (filter.outcome !== undefined) {
      this.outcome = filter.outcome;
    }
  }

  static fromQuery(query: unknown): AuditEventFilterDto {
    return new AuditEventFilterDto(parseAuditEventFilterQuery(query));
  }

  static validate(query: unknown): AuditEventFilter {
    return parseAuditEventFilterQuery(query);
  }

  toFilter(): AuditEventFilter {
    const filter: {
      from?: Date;
      to?: Date;
      actor?: string;
      action?: AuditActionValue;
      outcome?: AuditOutcomeValue;
    } = {};

    if (this.from !== undefined) {
      filter.from = this.from;
    }
    if (this.to !== undefined) {
      filter.to = this.to;
    }
    if (this.actor !== undefined) {
      filter.actor = this.actor;
    }
    if (this.action !== undefined) {
      filter.action = this.action;
    }
    if (this.outcome !== undefined) {
      filter.outcome = this.outcome;
    }

    return filter;
  }
}

/** Short aliases used by route and test callers. */
export { AuditEventFilterDto as AuditFilterDto };
export { AuditEventFilterDto as AuditQueryDto };

/**
 * Parses and validates raw query input.
 *
 * Blank optional form fields mean "no filter". Supplied values must be
 * scalars, dates must be real UTC calendar dates in YYYY-MM-DD form, and
 * action/outcome must be canonical allowlisted values. Unknown fields,
 * arrays, control characters, and reversed ranges are rejected with HTTP
 * 400 before the service is invoked.
 */
export function parseAuditEventFilterQuery(
  query: unknown,
): AuditEventFilter {
  if (query === undefined || query === null) {
    return {};
  }

  if (!isRecord(query)) {
    throw new AuditFilterValidationError([
      { field: "query", rule: "type" },
    ]);
  }

  const issues: AuditFilterFieldIssue[] = [];

  for (const field of Object.keys(query)) {
    if (!AUDIT_FILTER_FIELD_SET.has(field)) {
      // Do not reflect an arbitrary query key into the error response.
      issues.push({ field: "query", rule: "unknown_filter" });
    }
  }

  const fromText = readOptionalText(query, "from", issues);
  const toText = readOptionalText(query, "to", issues);
  const actorText = readOptionalText(query, "actor", issues);
  const actionText = readOptionalText(query, "action", issues);
  const outcomeText = readOptionalText(query, "outcome", issues);

  let from: Date | undefined;
  let to: Date | undefined;
  let actor: string | undefined;
  let action: AuditActionValue | undefined;
  let outcome: AuditOutcomeValue | undefined;

  if (fromText !== undefined) {
    from = parseUtcCalendarDate(fromText) ?? undefined;
    if (from === undefined) {
      issues.push({ field: "from", rule: "calendar_date" });
    }
  }

  if (toText !== undefined) {
    const toStart = parseUtcCalendarDate(toText);
    if (toStart === null) {
      issues.push({ field: "to", rule: "calendar_date" });
    } else {
      to = endOfUtcCalendarDay(toStart);
    }
  }

  if (actorText !== undefined) {
    if (
      Array.from(actorText).length > AUDIT_FILTER_ACTOR_MAX_CHARACTERS
    ) {
      issues.push({ field: "actor", rule: "max_length" });
    } else {
      actor = actorText;
    }
  }

  if (actionText !== undefined) {
    if (!isAuditActionValue(actionText)) {
      issues.push({ field: "action", rule: "allowlist" });
    } else {
      action = actionText;
    }
  }

  if (outcomeText !== undefined) {
    if (!isAuditOutcomeValue(outcomeText)) {
      issues.push({ field: "outcome", rule: "allowlist" });
    } else {
      outcome = outcomeText;
    }
  }

  if (
    from !== undefined &&
    to !== undefined &&
    from.getTime() > to.getTime()
  ) {
    issues.push({ field: "to", rule: "range_order" });
  }

  if (issues.length > 0) {
    throw new AuditFilterValidationError(issues);
  }

  const filter: {
    from?: Date;
    to?: Date;
    actor?: string;
    action?: AuditActionValue;
    outcome?: AuditOutcomeValue;
  } = {};

  if (from !== undefined) {
    filter.from = from;
  }
  if (to !== undefined) {
    filter.to = to;
  }
  if (actor !== undefined) {
    filter.actor = actor;
  }
  if (action !== undefined) {
    filter.action = action;
  }
  if (outcome !== undefined) {
    filter.outcome = outcome;
  }

  return filter;
}

/** Alias used by callers that name the operation as validation. */
export const validateAuditFilterQuery = parseAuditEventFilterQuery;

function readOptionalText(
  query: Record<string, unknown>,
  field: AuditFilterQueryField,
  issues: AuditFilterFieldIssue[],
): string | undefined {
  const raw = query[field];

  if (raw === undefined) {
    return undefined;
  }

  if (typeof raw !== "string") {
    issues.push({ field, rule: "type" });
    return undefined;
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return undefined;
  }

  if (UNICODE_CONTROL_CHARACTER_PATTERN.test(trimmed)) {
    issues.push({ field, rule: "control_character" });
    return undefined;
  }

  return trimmed;
}

/** Parses a strict, real UTC calendar date; invalid dates never roll over. */
function parseUtcCalendarDate(value: string): Date | null {
  const match = UTC_CALENDAR_DATE_PATTERN.exec(value);
  if (match === null) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  // MySQL DATETIME supports years 1000 through 9999. Rejecting other years
  // also avoids Date.UTC's special handling of years 0 through 99.
  if (year < 1000 || year > 9999) {
    return null;
  }

  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return date;
}

function endOfUtcCalendarDay(startOfDay: Date): Date {
  return new Date(
    Date.UTC(
      startOfDay.getUTCFullYear(),
      startOfDay.getUTCMonth(),
      startOfDay.getUTCDate(),
      23,
      59,
      59,
      999,
    ),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}