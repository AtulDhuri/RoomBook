import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectDataSource, InjectRepository } from "@nestjs/typeorm";
import { DataSource, EntityManager, Repository } from "typeorm";

import { AuditAction, AuditService } from "../audit/audit.service";
import { AuditOutcome } from "../audit/audit-event.entity";
import { canonicalizeSourceIp } from "../auth/login-rate-limit.service";
import { Guest } from "../guests/guest.entity";
import { Payment } from "../payments/payment.entity";
import { PropertySettingsService } from "../property/property-settings.service";
import { SERVER_CLOCK, ServerClock } from "../property/server-clock";
import { isCanonicalDate, isRoomUuid } from "../rooms/room-validation";
import {
  Booking,
  BookingStatus,
  CancellationChargeType,
} from "./booking.entity";
import type { BookingActorContext } from "./booking.service";
import { InventoryLockService } from "./inventory-lock.service";

const MAX_SOURCE_IP_LENGTH = 45;
const MAX_ACTOR_LOGIN_LENGTH = 254;
const UNKNOWN_SOURCE_IP = "unknown";
const MILLISECONDS_PER_DAY = 86_400_000;
const MONEY_PATTERN = /^([0-9]+)(?:\.([0-9]{1,2}))?$/;
const BASIS_POINTS_DENOMINATOR = 10_000n;
const HALF_BASIS_POINT_DENOMINATOR = 5_000n;

/** HTTP 400 for a malformed cancellation or no-show request. */
export class CancellationValidationError extends BadRequestException {
  readonly code = "CANCELLATION_INVALID";

  constructor(issues: readonly { field: string; rule: string }[]) {
    super({
      statusCode: 400,
      error: "Bad Request",
      code: "CANCELLATION_INVALID",
      message: "Check the cancellation request and try again.",
      fieldErrors: issues.map((issue) => ({
        field: issue.field,
        message: issue.rule,
      })),
      issues,
    });
    this.name = "CancellationValidationError";
  }
}

/** HTTP 404 when the Booking does not exist. */
export class CancellationBookingNotFoundError extends NotFoundException {
  readonly code = "BOOKING_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "BOOKING_NOT_FOUND",
      message: "The booking could not be found.",
    });
    this.name = "CancellationBookingNotFoundError";
  }
}

/** HTTP 409 when the Booking state does not permit the transition. */
export class CancellationConflictError extends ConflictException {
  readonly code: string;

  constructor(code: string, message: string) {
    super({ statusCode: 409, code, message });
    this.name = "CancellationConflictError";
    this.code = code;
  }
}

export type CancellationKind = "cancellation" | "no_show";

/** Pure, exact result of applying the Booking's policy snapshot. */
export interface CancellationChargeCalculation {
  /** Canonical `YYYY-MM-DD`: arrival date minus the snapshotted cutoff days. */
  readonly cutoffDate: string;
  /** True when the late branch applied (after the cutoff, or a no-show). */
  readonly isLate: boolean;
  /** Assessed charge as integer minor units, capped at the total. */
  readonly chargeMinorUnits: number;
  /** Assessed charge as a two-fractional-digit decimal string. */
  readonly charge: string;
}

export interface CancellationChargeInput {
  /** Canonical `YYYY-MM-DD` Business_Date. */
  readonly businessDate: string;
  /** Canonical `YYYY-MM-DD` arrival date. */
  readonly arrivalDate: string;
  readonly cutoffDays: number;
  readonly chargeType: CancellationChargeType;
  /** Snapshotted fixed amount or percentage as a decimal string. */
  readonly chargeValue: string;
  readonly accommodationTotal: string;
  /** A no-show always uses the late branch regardless of the cutoff. */
  readonly noShow?: boolean;
}

/**
 * The single calculation used by preview and commit. Money is integer
 * minor units; a percentage is converted to basis points and rounded half up
 * with exact integer arithmetic.
 */
export function calculateCancellationCharge(
  input: CancellationChargeInput,
): CancellationChargeCalculation {
  if (
    !isCanonicalDate(input.businessDate) ||
    !isCanonicalDate(input.arrivalDate)
  ) {
    throw new Error("A cancellation date is not a canonical calendar date.");
  }
  if (
    !Number.isSafeInteger(input.cutoffDays) ||
    input.cutoffDays < 0
  ) {
    throw new Error("A stored cancellation cutoff is invalid.");
  }

  const cutoffDate = subtractDays(input.arrivalDate, input.cutoffDays);
  const beforeCutoff = input.businessDate <= cutoffDate;
  const isLate = input.noShow === true || !beforeCutoff;
  const totalMinor = parseStoredMoney(
    input.accommodationTotal,
    "accommodation total",
  );

  let chargeMinor = 0;
  if (isLate) {
    if (input.chargeType === "fixed") {
      chargeMinor = Math.min(
        parseStoredMoney(input.chargeValue, "cancellation charge value"),
        totalMinor,
      );
    } else if (input.chargeType === "percent") {
      const basisPoints = BigInt(
        parseStoredMoney(input.chargeValue, "cancellation charge value"),
      );
      const rounded =
        (BigInt(totalMinor) * basisPoints + HALF_BASIS_POINT_DENOMINATOR) /
        BASIS_POINTS_DENOMINATOR;
      chargeMinor = Math.min(Number(rounded), totalMinor);
    } else if (input.chargeType !== "none") {
      throw new Error("A stored cancellation charge type is invalid.");
    }
  }

  return Object.freeze({
    cutoffDate,
    isLate,
    chargeMinorUnits: chargeMinor,
    charge: formatMinorUnits(chargeMinor),
  });
}

/** Everything the confirmation page needs, computed from locked or live data. */
export interface CancellationAssessment {
  readonly kind: CancellationKind;
  readonly bookingId: string;
  readonly bookingReference: string;
  readonly status: BookingStatus;
  readonly guestId: string;
  readonly guestName: string;
  readonly roomId: string;
  readonly arrivalDate: string;
  readonly departureDate: string;
  readonly currencyCode: string;
  readonly businessDate: string;
  readonly policyId: string | null;
  readonly policyName: string;
  readonly cutoffDays: number;
  readonly cutoffDate: string;
  readonly chargeType: CancellationChargeType;
  readonly chargeValue: string;
  readonly isLate: boolean;
  readonly accommodationTotal: string;
  readonly assessedCharge: string;
  readonly paymentTotal: string;
  /** `max(assessedCharge - paymentTotal, 0)` after the transition. */
  readonly outstandingBalance: string;
  /** `max(paymentTotal - assessedCharge, 0)`, for manual settlement. */
  readonly overpaymentAmount: string;
}

/** Result of a committed cancellation or no-show. */
export interface CancellationOutcome {
  readonly booking: Booking;
  readonly assessment: CancellationAssessment;
}

interface ResolvedActor {
  readonly staffAccountId: string;
  readonly loginIdentifier: string | null;
}

function resolveActor(context: BookingActorContext): ResolvedActor {
  const staffAccountId =
    typeof context?.actorStaffAccountId === "string"
      ? context.actorStaffAccountId.trim().toLowerCase()
      : "";
  const loginIdentifier =
    typeof context?.actorLoginIdentifier === "string" &&
    context.actorLoginIdentifier.trim().length > 0
      ? context.actorLoginIdentifier
          .trim()
          .slice(0, MAX_ACTOR_LOGIN_LENGTH)
      : null;

  if (!isRoomUuid(staffAccountId)) {
    throw new CancellationValidationError([
      { field: "actor", rule: "an authenticated staff account is required" },
    ]);
  }

  return { staffAccountId, loginIdentifier };
}

function resolveSourceIp(context: BookingActorContext): string {
  const supplied =
    typeof context?.sourceIp === "string" ? context.sourceIp : "";
  const canonical = canonicalizeSourceIp(supplied);

  return canonical.length === 0
    ? UNKNOWN_SOURCE_IP
    : canonical.slice(0, MAX_SOURCE_IP_LENGTH);
}

function requireBookingId(value: unknown): string {
  if (!isRoomUuid(value)) {
    throw new CancellationValidationError([
      { field: "bookingId", rule: "must be a valid identifier" },
    ]);
  }

  return value.toLowerCase();
}

/**
 * Parses a stored DECIMAL(12,2) string to integer minor units. The
 * accommodation total may exceed the single-night rate cap, so this does not
 * reuse the nightly-rate parser.
 */
function parseStoredMoney(value: unknown, label: string): number {
  const match =
    typeof value === "string" ? MONEY_PATTERN.exec(value.trim()) : null;

  if (match === null) {
    throw new Error(`A stored ${label} is not an exact decimal value.`);
  }

  const major = Number(match[1].replace(/^0+(?=[0-9])/, ""));
  const minorUnits = major * 100 + Number((match[2] ?? "").padEnd(2, "0"));

  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minorUnits)) {
    throw new Error(`A stored ${label} is outside the safe range.`);
  }

  return minorUnits;
}

function formatMinorUnits(minorUnits: number): string {
  if (!Number.isSafeInteger(minorUnits) || minorUnits < 0) {
    throw new Error("A cancellation amount is outside the safe range.");
  }

  const major = Math.floor(minorUnits / 100);
  const fraction = String(minorUnits % 100).padStart(2, "0");
  return `${major}.${fraction}`;
}

/** Subtracts whole days from a canonical date using UTC calendar math. */
function subtractDays(canonicalDate: string, days: number): string {
  const [year, month, day] = canonicalDate.split("-").map(Number);
  const instant = Date.UTC(year, month - 1, day) - days * MILLISECONDS_PER_DAY;

  return new Date(instant).toISOString().slice(0, 10);
}

function dateOnly(value: unknown, label: string): string {
  if (!isCanonicalDate(value)) {
    throw new Error(`A stored ${label} is not a canonical date.`);
  }

  return value;
}

/**
 * Cancellation and no-show assessment for one `confirmed` Booking.
 *
 * Preview and commit share `buildAssessment`, so the displayed charge is the
 * committed charge unless the Booking, Payments, or Business_Date changed.
 * Commit runs in InventoryLockService's transaction (Room row, then Booking
 * row), recomputes everything from locked data using the Booking's policy
 * snapshot and the server-derived Business_Date, writes the terminal status,
 * timestamp, and assessed charge, and records the Audit_Event through the
 * same EntityManager. Payments are only read, never changed. Inventory is
 * released because occupancy is derived from Booking_Status. Rejected
 * requests throw before any write.
 */
@Injectable()
export class CancellationService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @InjectRepository(Booking)
    private readonly bookings: Repository<Booking>,
    private readonly inventoryLocks: InventoryLockService,
    private readonly propertySettings: PropertySettingsService,
    private readonly audit: AuditService,
    @Inject(SERVER_CLOCK)
    private readonly serverClock: ServerClock,
  ) {}

  /** Read-only cancellation confirmation model. Mutates nothing. */
  async previewCancellation(
    bookingId: string,
  ): Promise<CancellationAssessment> {
    return this.preview(bookingId, "cancellation");
  }

  /** Read-only no-show assessment model. Mutates nothing. */
  async previewNoShow(bookingId: string): Promise<CancellationAssessment> {
    return this.preview(bookingId, "no_show");
  }

  async cancelBooking(
    bookingId: string,
    actorContext: BookingActorContext,
  ): Promise<CancellationOutcome> {
    return this.commit(bookingId, actorContext, "cancellation");
  }

  async markNoShow(
    bookingId: string,
    actorContext: BookingActorContext,
  ): Promise<CancellationOutcome> {
    return this.commit(bookingId, actorContext, "no_show");
  }

  private async preview(
    bookingId: string,
    kind: CancellationKind,
  ): Promise<CancellationAssessment> {
    const id = requireBookingId(bookingId);
    const businessDate = await this.propertySettings.getBusinessDate();
    const booking = await this.bookings.findOne({ where: { id } });

    if (booking === null) {
      throw new CancellationBookingNotFoundError();
    }

    this.assertEligible(booking, kind, businessDate);

    return this.buildAssessment(
      this.dataSource.manager,
      booking,
      kind,
      businessDate,
    );
  }

  private async commit(
    bookingId: string,
    actorContext: BookingActorContext,
    kind: CancellationKind,
  ): Promise<CancellationOutcome> {
    const id = requireBookingId(bookingId);
    const actor = resolveActor(actorContext);
    const sourceIp = resolveSourceIp(actorContext);
    const now = this.serverClock.now();
    const businessDate = await this.propertySettings.getBusinessDate();
    const roomId = await this.findRoomId(id);

    return this.inventoryLocks.runWithInventoryLocks(
      [roomId],
      id,
      async (manager) => {
        const booking = await manager.findOne(Booking, {
          where: { id },
          lock: { mode: "pessimistic_write" },
        });

        if (booking === null) {
          throw new CancellationBookingNotFoundError();
        }
        if (booking.roomId !== roomId) {
          throw new CancellationConflictError(
            "CANCELLATION_BOOKING_CHANGED",
            "The booking changed while the request was being processed. Try again.",
          );
        }

        this.assertEligible(booking, kind, businessDate);

        const assessment = await this.buildAssessment(
          manager,
          booking,
          kind,
          businessDate,
        );

        const previousStatus = booking.status;
        const newStatus: BookingStatus =
          kind === "cancellation" ? "cancelled" : "no_show";

        booking.status = newStatus;
        booking.assessedCancellationCharge = assessment.assessedCharge;
        if (kind === "cancellation") {
          booking.cancelledAt = new Date(now.getTime());
        } else {
          booking.noShowAt = new Date(now.getTime());
        }
        booking.updatedByStaffAccountId = actor.staffAccountId;
        booking.updatedAt = new Date(now.getTime());
        await manager.save(booking);

        await this.audit.record(
          {
            action:
              kind === "cancellation"
                ? AuditAction.BookingCancelled
                : AuditAction.BookingNoShow,
            outcome: AuditOutcome.Success,
            sourceIp,
            actorStaffAccountId: actor.staffAccountId,
            actorLoginIdentifier: actor.loginIdentifier,
            occurredAt: now,
            metadata: {
              bookingId: booking.id,
              bookingReference: booking.bookingReference,
              guestId: booking.guestId,
              roomId: booking.roomId,
              policyId: booking.cancellationPolicyId ?? undefined,
              changedFields: ["status"],
              previousBookingStatus: previousStatus,
              newBookingStatus: newStatus,
            },
          },
          manager,
        );

        return { booking, assessment };
      },
    );
  }

  /**
   * Only a `confirmed` Booking may be cancelled or marked no-show. A
   * no-show additionally requires the Business_Date to be on or after the
   * arrival date. Nothing is written when this throws.
   */
  private assertEligible(
    booking: Booking,
    kind: CancellationKind,
    businessDate: string,
  ): void {
    if (booking.status !== "confirmed") {
      const terminal =
        booking.status === "checked_out" ||
        booking.status === "cancelled" ||
        booking.status === "no_show";

      throw new CancellationConflictError(
        terminal
          ? "CANCELLATION_TERMINAL_STATUS"
          : kind === "cancellation"
            ? "CANCELLATION_STATUS_INVALID"
            : "NO_SHOW_STATUS_INVALID",
        terminal
          ? "This booking is closed and no longer permits cancellation or no-show."
          : kind === "cancellation"
            ? "Only a confirmed booking can be cancelled."
            : "Only a confirmed booking can be marked as a no-show.",
      );
    }

    if (
      kind === "no_show" &&
      businessDate < dateOnly(booking.arrivalDate, "arrival date")
    ) {
      throw new CancellationConflictError(
        "NO_SHOW_BEFORE_ARRIVAL",
        "A booking can be marked as a no-show only on or after its arrival date.",
      );
    }
  }

  private async buildAssessment(
    manager: EntityManager,
    booking: Booking,
    kind: CancellationKind,
    businessDate: string,
  ): Promise<CancellationAssessment> {
    const arrivalDate = dateOnly(booking.arrivalDate, "arrival date");
    const departureDate = dateOnly(booking.departureDate, "departure date");

    const calculation = calculateCancellationCharge({
      businessDate,
      arrivalDate,
      cutoffDays: booking.cancellationCutoffDays,
      chargeType: booking.cancellationChargeType,
      chargeValue: booking.cancellationChargeValue,
      accommodationTotal: booking.accommodationTotal,
      noShow: kind === "no_show",
    });

    const guest = await manager.findOne(Guest, {
      where: { id: booking.guestId },
      select: { id: true, fullName: true },
    });
    const paymentRows = await manager.find(Payment, {
      where: { bookingId: booking.id },
      select: { id: true, amount: true },
    });

    let paidMinor = 0;
    for (const row of paymentRows) {
      paidMinor += parseStoredMoney(row.amount, "payment amount");

      if (!Number.isSafeInteger(paidMinor)) {
        throw new Error("The payment total is outside the safe range.");
      }
    }

    return Object.freeze({
      kind,
      bookingId: booking.id,
      bookingReference: booking.bookingReference,
      status: booking.status,
      guestId: booking.guestId,
      guestName: guest?.fullName ?? "",
      roomId: booking.roomId,
      arrivalDate,
      departureDate,
      currencyCode: booking.currencyCode,
      businessDate,
      policyId: booking.cancellationPolicyId,
      policyName: booking.cancellationPolicyName,
      cutoffDays: booking.cancellationCutoffDays,
      cutoffDate: calculation.cutoffDate,
      chargeType: booking.cancellationChargeType,
      chargeValue: booking.cancellationChargeValue,
      isLate: calculation.isLate,
      accommodationTotal: formatMinorUnits(
        parseStoredMoney(booking.accommodationTotal, "accommodation total"),
      ),
      assessedCharge: calculation.charge,
      paymentTotal: formatMinorUnits(paidMinor),
      outstandingBalance: formatMinorUnits(
        Math.max(calculation.chargeMinorUnits - paidMinor, 0),
      ),
      overpaymentAmount: formatMinorUnits(
        Math.max(paidMinor - calculation.chargeMinorUnits, 0),
      ),
    });
  }

  private async findRoomId(bookingId: string): Promise<string> {
    const booking = await this.bookings.findOne({
      where: { id: bookingId },
      select: { id: true, roomId: true },
    });

    if (booking === null) {
      throw new CancellationBookingNotFoundError();
    }

    return booking.roomId;
  }
}

export { CancellationService as BookingCancellationService };
