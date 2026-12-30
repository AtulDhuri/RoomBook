import { Controller, Get, Query, Render, Req } from "@nestjs/common";
import type { Request } from "express";

import { CsrfService } from "../auth/csrf.service";
import { navigationForSession } from "../auth/navigation-policy";
import { Roles } from "../auth/permissions";
import { getRequestSession } from "../auth/session.middleware";
import {
  paginate,
  parsePagination,
  withoutPagination,
} from "../common/pagination";
import type { PaginationViewModel } from "../common/pagination";
import {
  DEFAULT_PRODUCT_NAME,
  formatDate,
} from "../common/views/handlebars-view";
import { NavigationItem } from "../common/views/view-models";
import { StaffRole } from "../staff/staff-account.entity";
import {
  AuditEventFilterDto,
  AuditFilterValidationError,
} from "./audit-filter.dto";
import {
  AUDIT_ACTIONS,
  AuditActionValue,
  AuditEventFilter,
  AuditEventView,
  AuditMetadata,
  AuditOutcomeValue,
  AuditService,
} from "./audit.service";

/** Root-relative controller path for the Administrator audit query. */
export const AUDIT_ROUTE = "activity-log";
export const AUDIT_BASE_PATH = `/${AUDIT_ROUTE}`;

/** View and copy for the Administrator activity page. */
export const AUDIT_VIEW = "audit/list";
export const AUDIT_VIEWS = Object.freeze({ list: AUDIT_VIEW });
export const AUDIT_PAGE_TITLE = "Activity log";
export const AUDIT_PAGE_INTRO =
  "Choose any filters, then show the matching activity.";
export const AUDIT_PRIMARY_ACTION_LABEL = "Show activity";
export const AUDIT_CLEAR_FILTERS_LABEL = "Clear filters";

interface AuditLayoutModel {
  readonly productName: string;
  readonly displayName: string;
  readonly role: StaffRole;
  readonly navigation: NavigationItem[];
  readonly csrfToken?: string;
}

export interface AuditFilterFormModel {
  readonly from: string;
  readonly to: string;
  readonly actor: string;
  readonly action: string;
  readonly outcome: string;
}

export interface AuditFilterOption {
  readonly value: string;
  readonly label: string;
}

/** Safe, preformatted audit row. Every value is rendered as escaped text. */
export interface AuditEventRow {
  readonly occurredAtIso: string;
  readonly occurredAtDisplay: string;
  readonly actorDisplay: string;
  readonly actionLabel: string;
  readonly outcomeLabel: string;
  readonly sourceIp: string;
  readonly metadataLines: readonly string[];
}

export interface AuditListPageModel extends AuditLayoutModel {
  readonly pageTitle: string;
  readonly pageIntro: string;
  readonly primaryActionLabel: string;
  readonly clearFiltersLabel: string;
  readonly filters: AuditFilterFormModel;
  readonly actionOptions: readonly AuditFilterOption[];
  readonly outcomeOptions: readonly AuditFilterOption[];
  readonly events: readonly AuditEventRow[];
  readonly pagination: PaginationViewModel;
  readonly resultSummary: string;
  readonly hasFilters: boolean;
}

const AUDIT_ACTION_LABELS: Readonly<Record<AuditActionValue, string>> =
  Object.freeze({
    login: "Sign in",
    logout: "Sign out",
    login_rate_limited: "Sign-in attempts limited",
    password_change: "Password change",
    staff_account_created: "Staff account created",
    staff_account_updated: "Staff account updated",
    staff_account_role_changed: "Role changed",
    staff_account_activated: "Account activated",
    staff_account_deactivated: "Account deactivated",
    staff_account_password_reset: "Password reset",
    session_revoked: "Access ended",
    csrf_rejected: "Request blocked",
    room_created: "Room created",
    room_updated: "Room updated",
    room_deactivated: "Room deactivated",
    room_reactivated: "Room reactivated",
    room_price_override_created: "Price override created",
    room_price_override_updated: "Price override updated",
    room_price_override_removed: "Price override removed",
    cancellation_policy_created: "Cancellation policy created",
    cancellation_policy_updated: "Cancellation policy updated",
    cancellation_policy_deactivated: "Cancellation policy deactivated",
    cancellation_policy_reactivated: "Cancellation policy reactivated",
    cancellation_policy_default_changed: "Default policy changed",
    guest_created: "Guest created",
    guest_updated: "Guest updated",
    guest_deactivated: "Guest deactivated",
    guest_reactivated: "Guest reactivated",
    guest_preference_created: "Guest preference created",
    guest_preference_updated: "Guest preference updated",
    guest_preference_removed: "Guest preference removed",
    booking_created: "Booking created",
    booking_modified: "Booking modified",
    booking_checked_in: "Booking checked in",
    booking_checked_out: "Booking checked out",
    booking_cancelled: "Booking cancelled",
    booking_no_show: "Booking marked no-show",
    booking_food_note_created: "Food note added",
    booking_food_note_updated: "Food note updated",
    booking_food_note_removed: "Food note removed",
    payment_recorded: "Payment recorded",
    property_settings_updated: "Hotel details updated",
    invoice_issued: "Invoice issued",
    ca_report_generated: "CA report generated",
    ca_report_downloaded: "CA report downloaded",
    database_backup_generated: "Database backup generated",
  });

const AUDIT_OUTCOME_LABELS: Readonly<Record<AuditOutcomeValue, string>> =
  Object.freeze({
    success: "Success",
    failure: "Failure",
  });

const AUDIT_CHANGED_FIELD_LABELS: Readonly<Record<string, string>> =
  Object.freeze({
    loginIdentifier: "Staff login",
    displayName: "Display name",
    role: "Role",
    status: "Status",
    password: "Password",
    mustChangePassword: "Password change required",
    roomNumber: "Room number",
    roomType: "Room type",
    capacity: "Capacity",
    baseNightlyRate: "Base nightly rate",
    startDate: "Start date",
    endDate: "End date",
    nightlyRate: "Nightly rate",
    name: "Policy name",
    cutoffDays: "Cancellation cutoff",
    lateChargeType: "Late charge type",
    lateChargeValue: "Late charge value",
    isDefault: "Default policy",
    fullName: "Guest name",
    category: "Preference category",
    details: "Preference details",
    arrivalDate: "Arrival date",
    departureDate: "Departure date",
    roomId: "Room",
    payment: "Payment",
    noteText: "Food note text",
    serviceDate: "Food note service date",
  });

const AUDIT_STATUS_LABELS: Readonly<Record<string, string>> = Object.freeze({
  active: "Active",
  deactivated: "Deactivated",
});

const AUDIT_BOOKING_STATUS_LABELS: Readonly<Record<string, string>> =
  Object.freeze({
    confirmed: "Confirmed",
    checked_in: "Checked in",
    checked_out: "Checked out",
    cancelled: "Cancelled",
    no_show: "No-show",
  });

/** Fixed filter options; values remain the canonical allowlisted criteria. */
const AUDIT_ACTION_OPTIONS: readonly AuditFilterOption[] = AUDIT_ACTIONS.map(
  (value) => ({
    value,
    label: AUDIT_ACTION_LABELS[value],
  }),
);

const AUDIT_OUTCOME_OPTIONS: readonly AuditFilterOption[] = Object.freeze([
  Object.freeze({ value: "success", label: AUDIT_OUTCOME_LABELS.success }),
  Object.freeze({ value: "failure", label: AUDIT_OUTCOME_LABELS.failure }),
]);

function hasOwn(record: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function actionLabel(value: string): string {
  return hasOwn(AUDIT_ACTION_LABELS, value)
    ? AUDIT_ACTION_LABELS[value as AuditActionValue]
    : "Recorded activity";
}

function outcomeLabel(value: string): string {
  return hasOwn(AUDIT_OUTCOME_LABELS, value)
    ? AUDIT_OUTCOME_LABELS[value as AuditOutcomeValue]
    : "Recorded";
}

function statusLabel(value: string | undefined): string {
  if (value === undefined) {
    return "Not set";
  }

  return hasOwn(AUDIT_STATUS_LABELS, value)
    ? AUDIT_STATUS_LABELS[value]
    : "Not set";
}

function bookingStatusLabel(value: string | undefined): string {
  if (value === undefined) {
    return "Not set";
  }

  return hasOwn(AUDIT_BOOKING_STATUS_LABELS, value)
    ? AUDIT_BOOKING_STATUS_LABELS[value]
    : "Not set";
}

function formatUtcTimestamp(value: Date): {
  readonly iso: string;
  readonly display: string;
} {
  const date =
    value instanceof Date && !Number.isNaN(value.getTime())
      ? value
      : new Date(0);
  const iso = date.toISOString();

  return {
    iso,
    display: `${formatDate(iso.slice(0, 10))} ${iso.slice(11, 19)} UTC`,
  };
}

function actorDisplay(event: AuditEventView): string {
  if (event.actorLoginIdentifier !== null) {
    return event.actorLoginIdentifier;
  }

  if (event.actorStaffAccountId !== null) {
    return event.actorStaffAccountId;
  }

  return "Not recorded";
}

function displayDate(value: string | undefined): string | undefined {
  return value === undefined ? undefined : formatDate(value);
}

function metadataTransition(
  previous: string | undefined,
  next: string | undefined,
): string {
  if (previous === undefined) {
    return next ?? "Not set";
  }

  if (next === undefined) {
    return previous;
  }

  return `${previous} to ${next}`;
}

/**
 * Rebuilds display lines from the already-allowlisted audit metadata. No
 * unknown key or secret-bearing value can reach the template.
 */
function metadataLines(metadata: AuditMetadata): string[] {
  const lines: string[] = [];
  const changedFields = metadata.changedFields ?? [];

  if (changedFields.length > 0) {
    const labels = changedFields.map(
      (field) => AUDIT_CHANGED_FIELD_LABELS[field] ?? "Detail",
    );
    lines.push(`Changed: ${labels.join(", ")}`);
  }

  if (metadata.bookingReference !== undefined) {
    lines.push(`Booking reference: ${metadata.bookingReference}`);
  }

  if (metadata.bookingId !== undefined) {
    lines.push(`Booking: ${metadata.bookingId}`);
  }

  if (metadata.paymentId !== undefined) {
    lines.push(`Payment: ${metadata.paymentId}`);
  }

  if (metadata.roomId !== undefined) {
    lines.push(`Room: ${metadata.roomId}`);
  }

  if (
    metadata.previousRoomId !== undefined ||
    metadata.newRoomId !== undefined
  ) {
    lines.push(
      `Room: ${metadataTransition(
        metadata.previousRoomId,
        metadata.newRoomId,
      )}`,
    );
  }

  if (metadata.overrideId !== undefined) {
    lines.push(`Price override: ${metadata.overrideId}`);
  }

  if (metadata.policyId !== undefined) {
    lines.push(`Cancellation policy: ${metadata.policyId}`);
  }

  if (metadata.guestId !== undefined) {
    lines.push(`Guest: ${metadata.guestId}`);
  }

  if (metadata.preferenceId !== undefined) {
    lines.push(`Guest preference: ${metadata.preferenceId}`);
  }

  if (metadata.foodNoteId !== undefined) {
    lines.push(`Food note: ${metadata.foodNoteId}`);
  }

  if (
    metadata.previousArrivalDate !== undefined ||
    metadata.newArrivalDate !== undefined
  ) {
    lines.push(
      `Arrival date: ${metadataTransition(
        displayDate(metadata.previousArrivalDate),
        displayDate(metadata.newArrivalDate),
      )}`,
    );
  }

  if (
    metadata.previousDepartureDate !== undefined ||
    metadata.newDepartureDate !== undefined
  ) {
    lines.push(
      `Departure date: ${metadataTransition(
        displayDate(metadata.previousDepartureDate),
        displayDate(metadata.newDepartureDate),
      )}`,
    );
  }

  if (
    metadata.previousBookingStatus !== undefined ||
    metadata.newBookingStatus !== undefined
  ) {
    lines.push(
      `Booking status: ${metadataTransition(
        metadata.previousBookingStatus !== undefined
          ? bookingStatusLabel(metadata.previousBookingStatus)
          : undefined,
        metadata.newBookingStatus !== undefined
          ? bookingStatusLabel(metadata.newBookingStatus)
          : undefined,
      )}`,
    );
  }

  if (
    metadata.previousRole !== undefined ||
    metadata.newRole !== undefined
  ) {
    lines.push(
      `Role: ${metadata.previousRole ?? "Not set"} to ${
        metadata.newRole ?? "Not set"
      }`,
    );
  }

  if (
    metadata.previousStatus !== undefined ||
    metadata.newStatus !== undefined
  ) {
    lines.push(
      `Status: ${statusLabel(metadata.previousStatus)} to ${statusLabel(
        metadata.newStatus,
      )}`,
    );
  }

  return lines;
}

function toAuditEventRow(event: AuditEventView): AuditEventRow {
  const occurredAt = formatUtcTimestamp(event.occurredAt);

  return {
    occurredAtIso: occurredAt.iso,
    occurredAtDisplay: occurredAt.display,
    actorDisplay: actorDisplay(event),
    actionLabel: actionLabel(event.action),
    outcomeLabel: outcomeLabel(event.outcome),
    sourceIp: event.sourceIp,
    metadataLines: metadataLines(event.metadata),
  };
}

function hasAuditFilters(filter: AuditEventFilter): boolean {
  return (
    filter.from !== undefined ||
    filter.to !== undefined ||
    filter.actor !== undefined ||
    filter.action !== undefined ||
    filter.outcome !== undefined
  );
}

function normalizedAuditFilterQuery(
  filter: AuditEventFilter,
): Record<string, string> {
  return {
    ...(filter.from !== undefined
      ? { from: filter.from.toISOString().slice(0, 10) }
      : {}),
    ...(filter.to !== undefined
      ? { to: filter.to.toISOString().slice(0, 10) }
      : {}),
    ...(filter.actor !== undefined ? { actor: filter.actor } : {}),
    ...(filter.action !== undefined ? { action: filter.action } : {}),
    ...(filter.outcome !== undefined ? { outcome: filter.outcome } : {}),
  };
}

function resultSummary(
  eventCount: number,
  filtered: boolean,
): string {
  if (eventCount === 0) {
    return filtered
      ? "No activity matches these filters."
      : "No activity has been recorded yet.";
  }

  if (eventCount === 1) {
    return filtered
      ? "1 activity record matches these filters."
      : "1 activity record.";
  }

  return filtered
    ? `${eventCount} activity records match these filters.`
    : `${eventCount} activity records.`;
}

/**
 * Administrator-only audit query route.
 *
 * The explicit @Roles(StaffRole.Admin) metadata is the route's permission
 * contract. The method-agnostic Administrator_Path middleware remains
 * defense in depth for unmatched methods and paths, not a substitute for
 * this route-level metadata.
 *
 * Browser requests receive the Activity log page. Direct service-level
 * callers keep the secret-safe event projection contract used by the audit
 * filtering layer.
 */
@Controller(AUDIT_ROUTE)
export class AuditController {
  constructor(
    private readonly audit: AuditService,
    private readonly csrf: CsrfService = new CsrfService(),
  ) {}

  @Get()
  @Roles(StaffRole.Admin)
  @Render(AUDIT_VIEW)
  async list(
    @Query() query: Record<string, unknown>,
    @Req() request?: Request,
  ): Promise<AuditEventView[] | AuditListPageModel> {
    if (request === undefined) {
      return this.queryEvents(query);
    }

    const paginationRequest = parsePagination(query);
    const filterQuery = withoutPagination(query, "page");
    const filter = AuditEventFilterDto.fromQuery(filterQuery);
    const normalizedFilter = filter.toFilter();
    const events = await this.audit.query(normalizedFilter);
    const eventPage = paginate(events, paginationRequest, {
      basePath: AUDIT_BASE_PATH,
      query: normalizedAuditFilterQuery(normalizedFilter),
      label: "Activity log pagination",
    });

    return this.pageModel(
      request,
      normalizedFilter,
      eventPage.items,
      eventPage.pagination,
    );
  }

  /** Alias for callers that name the route action after the resource. */
  @Roles(StaffRole.Admin)
  async index(query: unknown): Promise<AuditEventView[]> {
    return this.queryEvents(query);
  }

  /** Alias for callers that name the route action after the page. */
  @Roles(StaffRole.Admin)
  async getAudit(query: unknown): Promise<AuditEventView[]> {
    return this.queryEvents(query);
  }

  private async queryEvents(query: unknown): Promise<AuditEventView[]> {
    const filter = AuditEventFilterDto.fromQuery(query);
    return this.audit.query(filter.toFilter());
  }

  private pageModel(
    request: Request,
    filter: AuditEventFilter,
    events: readonly AuditEventView[],
    pagination: PaginationViewModel,
  ): AuditListPageModel {
    const session = getRequestSession(request);
    const csrfToken = this.csrfToken(session);
    const filtered = hasAuditFilters(filter);

    return {
      productName: DEFAULT_PRODUCT_NAME,
      displayName: session?.account?.displayName ?? "",
      role: session?.account?.role ?? StaffRole.Staff,
      navigation: navigationForSession(session, AUDIT_BASE_PATH),
      ...(csrfToken !== undefined ? { csrfToken } : {}),
      pageTitle: AUDIT_PAGE_TITLE,
      pageIntro: AUDIT_PAGE_INTRO,
      primaryActionLabel: AUDIT_PRIMARY_ACTION_LABEL,
      clearFiltersLabel: AUDIT_CLEAR_FILTERS_LABEL,
      filters: {
        from: filter.from !== undefined ? filter.from.toISOString().slice(0, 10) : "",
        to: filter.to !== undefined ? filter.to.toISOString().slice(0, 10) : "",
        actor: filter.actor ?? "",
        action: filter.action ?? "",
        outcome: filter.outcome ?? "",
      },
      actionOptions: AUDIT_ACTION_OPTIONS,
      outcomeOptions: AUDIT_OUTCOME_OPTIONS,
      events: events.map(toAuditEventRow),
      pagination,
      resultSummary: resultSummary(pagination.totalItems, filtered),
      hasFilters: filtered,
    };
  }

  private csrfToken(
    session: ReturnType<typeof getRequestSession>,
  ): string | undefined {
    if (session === null) {
      return undefined;
    }

    try {
      return this.csrf.createToken(session);
    } catch {
      return undefined;
    }
  }
}

export { AuditFilterValidationError };