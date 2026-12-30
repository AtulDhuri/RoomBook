import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, Repository } from "typeorm";

import {
  BOOKING_STATUSES,
  BookingStatus,
} from "../bookings/booking.entity";
import { isCanonicalDate } from "../rooms/room-validation";
import { StaffRole } from "../staff/staff-account.entity";
import { AuditEvent, AuditOutcome } from "./audit-event.entity";

/**
 * Security-relevant actions that may be persisted.
 *
 * The action describes what happened; the outcome describes whether it
 * succeeded. Aliases such as LoginSuccess and LoginFailure keep call sites
 * expressive while storing the same allowlisted action value with the
 * corresponding AuditOutcome.
 */
export enum AuditAction {
  Login = "login",
  LoginSuccess = "login",
  LoginFailure = "login",
  Logout = "logout",
  LoginRateLimited = "login_rate_limited",
  RateLimitedLogin = "login_rate_limited",
  PasswordChange = "password_change",
  PasswordChangeSuccess = "password_change",
  PasswordChangeFailure = "password_change",
  StaffAccountCreated = "staff_account_created",
  StaffAccountCreate = "staff_account_created",
  StaffAccountUpdated = "staff_account_updated",
  StaffAccountUpdate = "staff_account_updated",
  StaffAccountChange = "staff_account_updated",
  StaffAccountChanged = "staff_account_updated",
  StaffAccountProfileUpdated = "staff_account_updated",
  StaffAccountRoleChanged = "staff_account_role_changed",
  StaffAccountRoleChange = "staff_account_role_changed",
  RoleChanged = "staff_account_role_changed",
  StaffAccountActivated = "staff_account_activated",
  StaffAccountActivate = "staff_account_activated",
  StaffAccountActivation = "staff_account_activated",
  StaffAccountDeactivated = "staff_account_deactivated",
  StaffAccountDeactivate = "staff_account_deactivated",
  StaffAccountDeactivation = "staff_account_deactivated",
  StaffAccountPasswordReset = "staff_account_password_reset",
  SessionRevoked = "session_revoked",
  SessionRevocation = "session_revoked",
  CsrfRejected = "csrf_rejected",
  CsrfRejection = "csrf_rejected",
  RoomCreated = "room_created",
  RoomCreate = "room_created",
  RoomUpdated = "room_updated",
  RoomUpdate = "room_updated",
  RoomDeactivated = "room_deactivated",
  RoomDeactivate = "room_deactivated",
  RoomReactivated = "room_reactivated",
  RoomReactivate = "room_reactivated",
  RoomPriceOverrideCreated = "room_price_override_created",
  RoomPriceOverrideCreate = "room_price_override_created",
  RoomPriceOverrideUpdated = "room_price_override_updated",
  RoomPriceOverrideUpdate = "room_price_override_updated",
  RoomPriceOverrideRemoved = "room_price_override_removed",
  RoomPriceOverrideRemove = "room_price_override_removed",
  CancellationPolicyCreated = "cancellation_policy_created",
  CancellationPolicyUpdated = "cancellation_policy_updated",
  CancellationPolicyDeactivated = "cancellation_policy_deactivated",
  CancellationPolicyReactivated = "cancellation_policy_reactivated",
  CancellationPolicyDefaultChanged = "cancellation_policy_default_changed",
  GuestCreated = "guest_created",
  GuestCreate = "guest_created",
  GuestUpdated = "guest_updated",
  GuestUpdate = "guest_updated",
  GuestDeactivated = "guest_deactivated",
  GuestDeactivate = "guest_deactivated",
  GuestReactivated = "guest_reactivated",
  GuestReactivate = "guest_reactivated",
  GuestPreferenceCreated = "guest_preference_created",
  GuestPreferenceCreate = "guest_preference_created",
  GuestPreferenceUpdated = "guest_preference_updated",
  GuestPreferenceUpdate = "guest_preference_updated",
  GuestPreferenceRemoved = "guest_preference_removed",
  GuestPreferenceRemove = "guest_preference_removed",
  BookingCreated = "booking_created",
  BookingModified = "booking_modified",
  BookingCheckedIn = "booking_checked_in",
  BookingCheckedOut = "booking_checked_out",
  BookingCancelled = "booking_cancelled",
  BookingNoShow = "booking_no_show",
  BookingFoodNoteCreated = "booking_food_note_created",
  BookingFoodNoteUpdated = "booking_food_note_updated",
  BookingFoodNoteRemoved = "booking_food_note_removed",
  PaymentRecorded = "payment_recorded",
  PropertySettingsUpdated = "property_settings_updated",
  InvoiceIssued = "invoice_issued",
  CaReportGenerated = "ca_report_generated",
  CaReportDownloaded = "ca_report_downloaded",
  DatabaseBackupGenerated = "database_backup_generated",
}

/** Canonical action values. Duplicated enum aliases are not separate actions. */
export const AUDIT_ACTIONS = [
  AuditAction.Login,
  AuditAction.Logout,
  AuditAction.LoginRateLimited,
  AuditAction.PasswordChange,
  AuditAction.StaffAccountCreated,
  AuditAction.StaffAccountUpdated,
  AuditAction.StaffAccountRoleChanged,
  AuditAction.StaffAccountActivated,
  AuditAction.StaffAccountDeactivated,
  AuditAction.StaffAccountPasswordReset,
  AuditAction.SessionRevoked,
  AuditAction.CsrfRejected,
  AuditAction.RoomCreated,
  AuditAction.RoomUpdated,
  AuditAction.RoomDeactivated,
  AuditAction.RoomReactivated,
  AuditAction.RoomPriceOverrideCreated,
  AuditAction.RoomPriceOverrideUpdated,
  AuditAction.RoomPriceOverrideRemoved,
  AuditAction.CancellationPolicyCreated,
  AuditAction.CancellationPolicyUpdated,
  AuditAction.CancellationPolicyDeactivated,
  AuditAction.CancellationPolicyReactivated,
  AuditAction.CancellationPolicyDefaultChanged,
  AuditAction.GuestCreated,
  AuditAction.GuestUpdated,
  AuditAction.GuestDeactivated,
  AuditAction.GuestReactivated,
  AuditAction.GuestPreferenceCreated,
  AuditAction.GuestPreferenceUpdated,
  AuditAction.GuestPreferenceRemoved,
  AuditAction.BookingCreated,
  AuditAction.BookingModified,
  AuditAction.BookingCheckedIn,
  AuditAction.BookingCheckedOut,
  AuditAction.BookingCancelled,
  AuditAction.BookingNoShow,
  AuditAction.BookingFoodNoteCreated,
  AuditAction.BookingFoodNoteUpdated,
  AuditAction.BookingFoodNoteRemoved,
  AuditAction.PaymentRecorded,
  AuditAction.PropertySettingsUpdated,
  AuditAction.InvoiceIssued,
  AuditAction.CaReportGenerated,
  AuditAction.CaReportDownloaded,
  AuditAction.DatabaseBackupGenerated,
] as const;

export type AuditActionValue = `${AuditAction}`;
export type AuditOutcomeValue = `${AuditOutcome}`;

/**
 * Canonical filter values accepted by the Administrator audit query.
 *
 * Date bounds are UTC calendar-day bounds: `from` is the inclusive start of
 * the first day and `to` is the inclusive end of the last day. Actor text
 * matches either the stored staff-account identifier or the stored actor /
 * attempted-login identifier. The service combines every supplied criterion
 * with AND.
 */
export interface AuditEventFilter {
  readonly from?: Date;
  readonly to?: Date;
  readonly actor?: string;
  readonly action?: AuditActionValue;
  readonly outcome?: AuditOutcomeValue;
}

/** Compatibility aliases for callers that name the query criteria. */
export type AuditEventQuery = AuditEventFilter;
export type AuditQuery = AuditEventFilter;

/**
 * Secret-safe projection returned by the Administrator audit query.
 *
 * Metadata is rebuilt through the same allowlist sanitizer used for writes,
 * so legacy or directly inserted rows cannot expose secret-bearing keys.
 */
export interface AuditEventView {
  readonly id: string;
  readonly occurredAt: Date;
  readonly actorStaffAccountId: string | null;
  readonly actorLoginIdentifier: string | null;
  readonly sourceIp: string;
  readonly action: string;
  readonly outcome: AuditOutcome;
  readonly metadata: AuditMetadata;
}

export type AuditEventListItem = AuditEventView;
export type AuditEventProjection = AuditEventView;

/** Staff-account fields that may be named in audit metadata. */
export const AUDIT_CHANGED_FIELDS = [
  "loginIdentifier",
  "displayName",
  "role",
  "status",
  "password",
  "mustChangePassword",
  "roomNumber",
  "roomType",
  "capacity",
  "baseNightlyRate",
  "startDate",
  "endDate",
  "nightlyRate",
  "name",
  "cutoffDays",
  "lateChargeType",
  "lateChargeValue",
  "isDefault",
  "fullName",
  "category",
  "details",
  "arrivalDate",
  "departureDate",
  "roomId",
  "payment",
  "noteText",
  "serviceDate",
  "hotelDetails",
  "accommodationSacCode",
] as const;

export type AuditChangedField = (typeof AUDIT_CHANGED_FIELDS)[number];
export type AuditAccountStatus = "active" | "deactivated";

/**
 * The complete safe metadata shape. Values are always rebuilt by the
 * allowlist sanitizer rather than copied from caller input.
 */
export type AuditMetadata = {
  readonly changedFields?: readonly AuditChangedField[];
  readonly bookingId?: string;
  readonly bookingReference?: string;
  readonly paymentId?: string;
  readonly roomId?: string;
  readonly previousRoomId?: string;
  readonly newRoomId?: string;
  readonly overrideId?: string;
  readonly policyId?: string;
  readonly guestId?: string;
  readonly preferenceId?: string;
  readonly foodNoteId?: string;
  readonly invoiceId?: string;
  readonly invoiceNumber?: string;
  readonly reportFrom?: string;
  readonly reportTo?: string;
  readonly reportFormat?: "screen" | "xlsx";
  readonly previousArrivalDate?: string;
  readonly newArrivalDate?: string;
  readonly previousDepartureDate?: string;
  readonly newDepartureDate?: string;
  readonly previousBookingStatus?: BookingStatus;
  readonly newBookingStatus?: BookingStatus;
  readonly previousRole?: StaffRole;
  readonly newRole?: StaffRole;
  readonly previousStatus?: AuditAccountStatus;
  readonly newStatus?: AuditAccountStatus;
};

/**
 * Runtime input shape. It deliberately permits unknown properties so callers
 * can pass request-derived objects and have every non-allowlisted value
 * discarded before persistence.
 */
export interface AuditMetadataInput {
  readonly changedFields?: unknown;
  readonly bookingId?: unknown;
  readonly bookingReference?: unknown;
  readonly paymentId?: unknown;
  readonly roomId?: unknown;
  readonly previousRoomId?: unknown;
  readonly newRoomId?: unknown;
  readonly overrideId?: unknown;
  readonly policyId?: unknown;
  readonly guestId?: unknown;
  readonly preferenceId?: unknown;
  readonly foodNoteId?: unknown;
  readonly invoiceId?: unknown;
  readonly invoiceNumber?: unknown;
  readonly reportFrom?: unknown;
  readonly reportTo?: unknown;
  readonly reportFormat?: unknown;
  readonly previousArrivalDate?: unknown;
  readonly newArrivalDate?: unknown;
  readonly previousDepartureDate?: unknown;
  readonly newDepartureDate?: unknown;
  readonly previousBookingStatus?: unknown;
  readonly newBookingStatus?: unknown;
  readonly previousRole?: unknown;
  readonly newRole?: unknown;
  readonly previousStatus?: unknown;
  readonly newStatus?: unknown;
  readonly [key: string]: unknown;
}

/** Common typed command accepted by AuditService.record. */
export interface AuditCommand {
  readonly action: AuditAction | AuditActionValue;
  readonly outcome: AuditOutcome | AuditOutcomeValue;
  readonly sourceIp: string;
  readonly actorStaffAccountId?: string | null;
  readonly actorLoginIdentifier?: string | null;
  readonly occurredAt?: Date;
  readonly metadata?: AuditMetadataInput | null;
}

export type LoginAuditCommand = AuditCommand & {
  readonly action: AuditAction.Login | Extract<AuditActionValue, "login">;
};
export type LogoutAuditCommand = AuditCommand & {
  readonly action: AuditAction.Logout | Extract<AuditActionValue, "logout">;
};
export type RateLimitAuditCommand = AuditCommand & {
  readonly action:
    | AuditAction.LoginRateLimited
    | Extract<AuditActionValue, "login_rate_limited">;
};
export type PasswordChangeAuditCommand = AuditCommand & {
  readonly action:
    | AuditAction.PasswordChange
    | Extract<AuditActionValue, "password_change">;
};
export type StaffAccountAuditCommand = AuditCommand & {
  readonly action:
    | AuditAction.StaffAccountCreated
    | AuditAction.StaffAccountUpdated
    | AuditAction.StaffAccountRoleChanged
    | AuditAction.StaffAccountActivated
    | AuditAction.StaffAccountDeactivated
    | AuditAction.StaffAccountPasswordReset
    | Extract<
        AuditActionValue,
        | "staff_account_created"
        | "staff_account_updated"
        | "staff_account_role_changed"
        | "staff_account_activated"
        | "staff_account_deactivated"
        | "staff_account_password_reset"
      >;
};
export type SessionRevocationAuditCommand = AuditCommand & {
  readonly action:
    | AuditAction.SessionRevoked
    | Extract<AuditActionValue, "session_revoked">;
};
export type CsrfRejectionAuditCommand = AuditCommand & {
  readonly action:
    | AuditAction.CsrfRejected
    | Extract<AuditActionValue, "csrf_rejected">;
};

/** A transaction-scoped EntityManager, or an options object containing one. */
export type AuditWriteContext =
  | EntityManager
  | {
      readonly manager?: EntityManager;
      readonly entityManager?: EntityManager;
    };

/** Invalid commands fail closed without being converted into audit rows. */
export class AuditValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuditValidationError";
  }
}

const AUDIT_ACTION_SET = new Set<string>(AUDIT_ACTIONS);
const AUDIT_OUTCOME_SET = new Set<string>(Object.values(AuditOutcome));
const CHANGED_FIELD_SET = new Set<string>(AUDIT_CHANGED_FIELDS);

/** True only for canonical, allowlisted audit action values. */
export function isAuditActionValue(
  value: unknown,
): value is AuditActionValue {
  return typeof value === "string" && AUDIT_ACTION_SET.has(value);
}

/** True only for allowlisted audit outcome values. */
export function isAuditOutcomeValue(
  value: unknown,
): value is AuditOutcomeValue {
  return typeof value === "string" && AUDIT_OUTCOME_SET.has(value);
}
const STAFF_ROLE_SET = new Set<string>(Object.values(StaffRole));
const ACCOUNT_STATUS_SET = new Set<string>([
  "active",
  "deactivated",
] satisfies readonly AuditAccountStatus[]);
const BOOKING_STATUS_SET = new Set<string>(BOOKING_STATUSES);
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001f\u007f]/;

const RAW_BODY_CONTAINER_KEYS = [
  "body",
  "rawBody",
  "requestBody",
  "request",
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function sanitizeChangedFields(value: unknown): AuditChangedField[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const fields: AuditChangedField[] = [];
  const seen = new Set<string>();

  for (const candidate of value) {
    if (typeof candidate !== "string") {
      continue;
    }

    // Accept the entity-style status name but persist the stable logical
    // command/metadata name. Other aliases are intentionally not accepted.
    const field = candidate === "isActive" ? "status" : candidate;

    if (!CHANGED_FIELD_SET.has(field) || seen.has(field)) {
      continue;
    }

    seen.add(field);
    fields.push(field as AuditChangedField);
  }

  return fields;
}

function sanitizeRole(value: unknown): StaffRole | undefined {
  return typeof value === "string" && STAFF_ROLE_SET.has(value)
    ? (value as StaffRole)
    : undefined;
}

function sanitizeStatus(value: unknown): AuditAccountStatus | undefined {
  return typeof value === "string" && ACCOUNT_STATUS_SET.has(value)
    ? (value as AuditAccountStatus)
    : undefined;
}

function sanitizeRoomId(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 36
    ? trimmed
    : undefined;
}

function sanitizeOverrideId(value: unknown): string | undefined {
  return sanitizeRoomId(value);
}

function sanitizePolicyId(value: unknown): string | undefined {
  return sanitizeRoomId(value);
}

function sanitizeGuestId(value: unknown): string | undefined {
  return sanitizeRoomId(value);
}

function sanitizePreferenceId(value: unknown): string | undefined {
  return sanitizeRoomId(value);
}

function sanitizeFoodNoteId(value: unknown): string | undefined {
  return sanitizeRoomId(value);
}

function sanitizeBookingId(value: unknown): string | undefined {
  return sanitizeRoomId(value);
}

function sanitizePaymentId(value: unknown): string | undefined {
  return sanitizeRoomId(value);
}

function sanitizeInvoiceId(value: unknown): string | undefined {
  return sanitizeRoomId(value);
}

function sanitizeInvoiceNumber(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return /^INV\/\d{2}-\d{2}\/\d{6}$/.test(trimmed) ? trimmed : undefined;
}

function sanitizeReportFormat(value: unknown): "screen" | "xlsx" | undefined {
  return value === "screen" || value === "xlsx" ? value : undefined;
}

function sanitizeBookingReference(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 &&
    trimmed.length <= 24 &&
    !CONTROL_CHARACTER_PATTERN.test(trimmed)
    ? trimmed
    : undefined;
}

function sanitizeCanonicalDate(value: unknown): string | undefined {
  return isCanonicalDate(value) ? value : undefined;
}

function sanitizeBookingStatus(
  value: unknown,
): BookingStatus | undefined {
  return typeof value === "string" && BOOKING_STATUS_SET.has(value)
    ? (value as BookingStatus)
    : undefined;
}

/**
 * Rebuilds metadata using only the audit allowlist.
 *
 * Unknown keys, secret-bearing keys, nested objects, invalid role/status
 * values, and non-array changed-field inputs are discarded. Valid
 * role/status before/after values are retained when supplied; callers set
 * them only for the fields that changed. The original input object is never
 * mutated or serialized.
 */
export function sanitizeAuditMetadata(input: unknown): AuditMetadata {
  if (!isRecord(input)) {
    return {};
  }

  const changedFields = sanitizeChangedFields(input.changedFields);
  const metadata: {
    changedFields?: readonly AuditChangedField[];
    bookingId?: string;
    bookingReference?: string;
    paymentId?: string;
    roomId?: string;
    previousRoomId?: string;
    newRoomId?: string;
    overrideId?: string;
    policyId?: string;
    guestId?: string;
    preferenceId?: string;
    foodNoteId?: string;
    invoiceId?: string;
    invoiceNumber?: string;
    reportFrom?: string;
    reportTo?: string;
    reportFormat?: "screen" | "xlsx";
    previousArrivalDate?: string;
    newArrivalDate?: string;
    previousDepartureDate?: string;
    newDepartureDate?: string;
    previousBookingStatus?: BookingStatus;
    newBookingStatus?: BookingStatus;
    previousRole?: StaffRole;
    newRole?: StaffRole;
    previousStatus?: AuditAccountStatus;
    newStatus?: AuditAccountStatus;
  } = {};

  if (changedFields.length > 0) {
    metadata.changedFields = changedFields;
  }

  const bookingId = sanitizeBookingId(input.bookingId);
  if (bookingId !== undefined) {
    metadata.bookingId = bookingId;
  }

  const bookingReference = sanitizeBookingReference(
    input.bookingReference,
  );
  if (bookingReference !== undefined) {
    metadata.bookingReference = bookingReference;
  }

  const paymentId = sanitizePaymentId(input.paymentId);
  if (paymentId !== undefined) {
    metadata.paymentId = paymentId;
  }

  const roomId = sanitizeRoomId(input.roomId);
  if (roomId !== undefined) {
    metadata.roomId = roomId;
  }

  const previousRoomId = sanitizeRoomId(input.previousRoomId);
  if (previousRoomId !== undefined) {
    metadata.previousRoomId = previousRoomId;
  }

  const newRoomId = sanitizeRoomId(input.newRoomId);
  if (newRoomId !== undefined) {
    metadata.newRoomId = newRoomId;
  }

  const overrideId = sanitizeOverrideId(input.overrideId);
  if (overrideId !== undefined) {
    metadata.overrideId = overrideId;
  }

  const policyId = sanitizePolicyId(input.policyId);
  if (policyId !== undefined) {
    metadata.policyId = policyId;
  }

  const guestId = sanitizeGuestId(input.guestId);
  if (guestId !== undefined) {
    metadata.guestId = guestId;
  }

  const preferenceId = sanitizePreferenceId(input.preferenceId);
  if (preferenceId !== undefined) {
    metadata.preferenceId = preferenceId;
  }

  const foodNoteId = sanitizeFoodNoteId(input.foodNoteId);
  if (foodNoteId !== undefined) {
    metadata.foodNoteId = foodNoteId;
  }

  const invoiceId = sanitizeInvoiceId(input.invoiceId);
  if (invoiceId !== undefined) metadata.invoiceId = invoiceId;
  const invoiceNumber = sanitizeInvoiceNumber(input.invoiceNumber);
  if (invoiceNumber !== undefined) metadata.invoiceNumber = invoiceNumber;
  const reportFrom = sanitizeCanonicalDate(input.reportFrom);
  if (reportFrom !== undefined) metadata.reportFrom = reportFrom;
  const reportTo = sanitizeCanonicalDate(input.reportTo);
  if (reportTo !== undefined) metadata.reportTo = reportTo;
  const reportFormat = sanitizeReportFormat(input.reportFormat);
  if (reportFormat !== undefined) metadata.reportFormat = reportFormat;

  const previousArrivalDate = sanitizeCanonicalDate(
    input.previousArrivalDate,
  );
  if (previousArrivalDate !== undefined) {
    metadata.previousArrivalDate = previousArrivalDate;
  }

  const newArrivalDate = sanitizeCanonicalDate(input.newArrivalDate);
  if (newArrivalDate !== undefined) {
    metadata.newArrivalDate = newArrivalDate;
  }

  const previousDepartureDate = sanitizeCanonicalDate(
    input.previousDepartureDate,
  );
  if (previousDepartureDate !== undefined) {
    metadata.previousDepartureDate = previousDepartureDate;
  }

  const newDepartureDate = sanitizeCanonicalDate(
    input.newDepartureDate,
  );
  if (newDepartureDate !== undefined) {
    metadata.newDepartureDate = newDepartureDate;
  }

  const previousBookingStatus = sanitizeBookingStatus(
    input.previousBookingStatus,
  );
  if (previousBookingStatus !== undefined) {
    metadata.previousBookingStatus = previousBookingStatus;
  }

  const newBookingStatus = sanitizeBookingStatus(input.newBookingStatus);
  if (newBookingStatus !== undefined) {
    metadata.newBookingStatus = newBookingStatus;
  }

  const previousRole = sanitizeRole(input.previousRole);
  const newRole = sanitizeRole(input.newRole);

  if (previousRole !== undefined) {
    metadata.previousRole = previousRole;
  }
  if (newRole !== undefined) {
    metadata.newRole = newRole;
  }

  const previousStatus = sanitizeStatus(input.previousStatus);
  const newStatus = sanitizeStatus(input.newStatus);

  if (previousStatus !== undefined) {
    metadata.previousStatus = previousStatus;
  }
  if (newStatus !== undefined) {
    metadata.newStatus = newStatus;
  }

  return metadata;
}

/**
 * Builds the only audit-event shape exposed by the Administrator query.
 * Database rows are never returned directly, so non-allowlisted metadata
 * keys cannot leak even if a row was written outside AuditService.record.
 */
export function toAuditEventView(event: AuditEvent): AuditEventView {
  return {
    id: event.id,
    occurredAt: event.occurredAt,
    actorStaffAccountId: event.actorStaffAccountId ?? null,
    actorLoginIdentifier: event.actorLoginIdentifier ?? null,
    sourceIp: event.sourceIp,
    action: event.action,
    outcome: event.outcome,
    metadata: sanitizeAuditMetadata(event.metadata),
  };
}
  function resolveManagerRepository(
  manager: unknown,
): Repository<AuditEvent> | undefined {
  if (!isRecord(manager)) {
    return undefined;
  }

  if (typeof manager.getRepository === "function") {
    return (manager as unknown as EntityManager).getRepository(AuditEvent);
  }

  // A minimal transaction double may expose save without getRepository.
  // Real callers use EntityManager, but accepting this shape keeps the
  // transaction boundary explicit in focused persistence checks.
  if (typeof manager.save === "function") {
    const save = manager.save as (...args: unknown[]) => unknown;
    const receiver = manager;

    return {
      save: async (event: AuditEvent): Promise<AuditEvent> => {
        const result =
          save.length >= 2
            ? await save.call(receiver, AuditEvent, event)
            : await save.call(receiver, event);
        return (result ?? event) as AuditEvent;
      },
    } as unknown as Repository<AuditEvent>;
  }

  return undefined;
}

function resolveRepository(
  defaultRepository: Repository<AuditEvent>,
  context?: AuditWriteContext,
): Repository<AuditEvent> {
  if (context === undefined) {
    return defaultRepository;
  }

  const directRepository = resolveManagerRepository(context);
  if (directRepository !== undefined) {
    return directRepository;
  }

  const options = context as {
    readonly manager?: EntityManager;
    readonly entityManager?: EntityManager;
  };
  const managerRepository = resolveManagerRepository(
    options.manager ?? options.entityManager,
  );

  if (managerRepository !== undefined) {
    return managerRepository;
  }

  throw new AuditValidationError(
    "A valid EntityManager is required for transactional audit writes.",
  );
}

function assertNotRawBody(command: Record<string, unknown>): void {
  for (const key of RAW_BODY_CONTAINER_KEYS) {
    if (Object.prototype.hasOwnProperty.call(command, key)) {
      throw new AuditValidationError(
        "Raw request bodies are not accepted as audit commands.",
      );
    }
  }
}

/**
 * Persists allowlisted, secret-safe audit events.
 *
 * Passing the EntityManager of a staff mutation makes the audit insert part
 * of that same transaction. Omitting it writes through the default
 * repository immediately, which is the required behavior for authentication
 * failures and other standalone security events.
 */
@Injectable()
export class AuditService {
  constructor(
    @InjectRepository(AuditEvent)
    private readonly auditEvents: Repository<AuditEvent>,
  ) {}

  async record(
    command: AuditCommand,
    context?: AuditWriteContext,
  ): Promise<AuditEvent> {
    if (!isRecord(command)) {
      throw new AuditValidationError("An audit command is required.");
    }

    assertNotRawBody(command as Record<string, unknown>);

    if (
      typeof command.action !== "string" ||
      !AUDIT_ACTION_SET.has(command.action)
    ) {
      throw new AuditValidationError("The audit action is not allowlisted.");
    }

    if (
      typeof command.outcome !== "string" ||
      !AUDIT_OUTCOME_SET.has(command.outcome)
    ) {
      throw new AuditValidationError("The audit outcome is not allowlisted.");
    }

    if (!isNonEmptyString(command.sourceIp)) {
      throw new AuditValidationError("A source IP address is required.");
    }

    const actorStaffAccountId = isNonEmptyString(command.actorStaffAccountId)
      ? command.actorStaffAccountId
      : null;
    const actorLoginIdentifier = isNonEmptyString(
      command.actorLoginIdentifier,
    )
      ? command.actorLoginIdentifier
      : null;

    if (
      command.action !== AuditAction.CsrfRejected &&
      actorStaffAccountId === null &&
      actorLoginIdentifier === null
    ) {
      throw new AuditValidationError(
        "An actor or attempted login identifier is required.",
      );
    }

    if (
      command.occurredAt !== undefined &&
      (!(command.occurredAt instanceof Date) ||
        Number.isNaN(command.occurredAt.getTime()))
    ) {
      throw new AuditValidationError("The audit timestamp is invalid.");
    }

    const event = new AuditEvent();
    event.occurredAt = command.occurredAt ?? new Date();
    event.actorStaffAccountId = actorStaffAccountId;
    event.actorLoginIdentifier = actorLoginIdentifier;
    event.sourceIp = command.sourceIp;
    event.action = command.action;
    event.outcome = command.outcome as AuditOutcome;
    event.metadata = sanitizeAuditMetadata(command.metadata);

    const repository = resolveRepository(this.auditEvents, context);
    return repository.save(event);
  }

  /**
   * Returns exactly the audit events matching every supplied filter.
   *
   * Every value is bound as a query parameter; no request text is
   * interpolated into SQL. Supplied criteria are combined with AND. The
   * actor criterion matches either stored actor column because audit events
   * may identify an account by UUID or an attempted login by identifier.
   */
  async query(
    filter: AuditEventFilter = {},
  ): Promise<AuditEventView[]> {
    const criteria = filter ?? {};
    const builder = this.auditEvents.createQueryBuilder("auditEvent");

    if (criteria.from !== undefined) {
      builder.andWhere("auditEvent.occurredAt >= :occurredFrom", {
        occurredFrom: criteria.from,
      });
    }

    if (criteria.to !== undefined) {
      builder.andWhere("auditEvent.occurredAt <= :occurredTo", {
        occurredTo: criteria.to,
      });
    }

    if (criteria.actor !== undefined) {
      builder.andWhere(
        "(auditEvent.actorStaffAccountId = :actor OR auditEvent.actorLoginIdentifier = :actor)",
        { actor: criteria.actor },
      );
    }

    if (criteria.action !== undefined) {
      builder.andWhere("auditEvent.action = :action", {
        action: criteria.action,
      });
    }

    if (criteria.outcome !== undefined) {
      builder.andWhere("auditEvent.outcome = :outcome", {
        outcome: criteria.outcome,
      });
    }

    builder
      .orderBy("auditEvent.occurredAt", "DESC")
      .addOrderBy("auditEvent.id", "DESC");

    const events = await builder.getMany();
    return events.map((event) => toAuditEventView(event));
  }

  /** Alias used by callers that describe the operation as a search. */
  async find(
    filter: AuditEventFilter = {},
  ): Promise<AuditEventView[]> {
    return this.query(filter);
  }

  /** Alias used by list-oriented callers. */
  async list(
    filter: AuditEventFilter = {},
  ): Promise<AuditEventView[]> {
    return this.query(filter);
  }
}

export { AuditService as AuditEventService };