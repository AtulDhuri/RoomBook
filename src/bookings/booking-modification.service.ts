import { nightTax, parseTaxRule } from "../billing/tax";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectDataSource, InjectRepository } from "@nestjs/typeorm";
import {
  DataSource,
  EntityManager,
  MoreThanOrEqual,
  Repository,
} from "typeorm";

import {
  AuditAction,
  AuditChangedField,
  AuditService,
} from "../audit/audit.service";
import { AuditOutcome } from "../audit/audit-event.entity";
import { PaymentService } from "../payments/payment.service";
import { PropertySettingsService } from "../property/property-settings.service";
import { SERVER_CLOCK, ServerClock } from "../property/server-clock";
import { Room } from "../rooms/room.entity";
import { isCanonicalDate, isRoomUuid } from "../rooms/room-validation";
import { standardTaxRule } from "./agreed-price";
import { AvailabilityService } from "./availability.service";
import { BookingNightlyRate } from "./booking-nightly-rate.entity";
import {
  BookingActorContext,
  BookingFieldIssue,
  BookingInventoryConflictError,
  BookingRoomInactiveError,
  BookingRoomNotFoundError,
  BookingService,
  BookingValidationError,
  enumerateNights,
  formatMinorUnits,
  resolveActor,
  resolveSourceIp,
  validateStayDates,
} from "./booking.service";
import { Booking, BookingStatus } from "./booking.entity";
import { InventoryLockService } from "./inventory-lock.service";

const MONEY_PATTERN = /^([0-9]+)(?:\.([0-9]{1,2}))?$/;
const COMMAND_FIELDS = [
  "arrivalDate",
  "departureDate",
  "roomId",
  "confirmTotalChange",
] as const;

/** HTTP 404 when the Booking to modify does not exist. */
export class BookingModificationNotFoundError extends NotFoundException {
  readonly code = "BOOKING_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "BOOKING_NOT_FOUND",
      message: "The booking could not be found.",
    });
    this.name = "BookingModificationNotFoundError";
  }
}

/** HTTP 409 when the Booking state or request context blocks the change. */
export class BookingModificationConflictError extends ConflictException {
  readonly code: string;

  constructor(code: string, message: string) {
    super({ statusCode: 409, code, message });
    this.name = "BookingModificationConflictError";
    this.code = code;
  }
}

/** Input for a confirmed-Booking date and/or Room change. */
export interface ModifyBookingCommand {
  /** New arrival. Omit to keep the current arrival date. */
  readonly arrivalDate?: string;
  /** New departure. Omit to keep the current departure date. */
  readonly departureDate?: string;
  /** Target Room. Omit to keep the current Room. */
  readonly roomId?: string;
  /**
   * Explicit approval of a changed accommodation total. Required (and only
   * honored) at commit; the review ignores it.
   */
  readonly confirmTotalChange?: boolean;
}

/** One nightly rate snapshot as exposed by a review. */
export interface ModificationNight {
  readonly stayDate: string;
  readonly nightlyRate: string;
}

/** Everything the review and confirmation pages need. */
export interface BookingModificationReview {
  readonly bookingId: string;
  readonly bookingReference: string;
  readonly status: BookingStatus;
  readonly currencyCode: string;
  readonly businessDate: string;
  readonly previousArrivalDate: string;
  readonly newArrivalDate: string;
  readonly previousDepartureDate: string;
  readonly newDepartureDate: string;
  readonly previousRoomId: string;
  readonly previousRoomNumber: string;
  readonly newRoomId: string;
  readonly newRoomNumber: string;
  /** Subset of `arrivalDate`, `departureDate`, `roomId` that differ. */
  readonly changedFields: readonly AuditChangedField[];
  readonly previousNights: readonly ModificationNight[];
  readonly newNights: readonly ModificationNight[];
  readonly previousTotal: string;
  readonly newTotal: string;
  readonly totalChanged: boolean;
  /** True when commit requires `confirmTotalChange: true`. */
  readonly confirmationRequired: boolean;
  /** Sum of all existing Payments, which a modification never changes. */
  readonly paymentTotal: string;
  /** `max(newTotal - paymentTotal, 0)`. */
  readonly outstandingBalance: string;
  /** `max(paymentTotal - newTotal, 0)`. */
  readonly overpaymentAmount: string;
}

/** Result of a committed modification. */
export interface BookingModificationOutcome {
  readonly booking: Booking;
  readonly review: BookingModificationReview;
}

interface ValidatedModifyCommand {
  readonly arrivalDate?: string;
  readonly departureDate?: string;
  readonly roomId?: string;
  readonly confirmTotalChange: boolean;
}

interface Evaluation {
  readonly review: BookingModificationReview;
  readonly nights: readonly ModificationNight[];
  readonly newTotal: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireBookingId(value: unknown): string {
  if (!isRoomUuid(value)) {
    throw new BookingValidationError([
      { field: "bookingId", rule: "must be a valid identifier" },
    ]);
  }

  return value.toLowerCase();
}

function validateCommand(command: unknown): ValidatedModifyCommand {
  const issues: BookingFieldIssue[] = [];

  if (!isRecord(command)) {
    throw new BookingValidationError([
      { field: "modification", rule: "a modification request is required" },
    ]);
  }

  for (const key of Object.keys(command)) {
    if (!(COMMAND_FIELDS as readonly string[]).includes(key)) {
      issues.push({ field: key, rule: "is not an allowed field" });
    }
  }

  let arrivalDate: string | undefined;
  let departureDate: string | undefined;
  let roomId: string | undefined;

  if (command.arrivalDate !== undefined) {
    if (isCanonicalDate(command.arrivalDate)) {
      arrivalDate = command.arrivalDate;
    } else {
      issues.push({
        field: "arrivalDate",
        rule: "must be a real calendar date in YYYY-MM-DD form",
      });
    }
  }

  if (command.departureDate !== undefined) {
    if (isCanonicalDate(command.departureDate)) {
      departureDate = command.departureDate;
    } else {
      issues.push({
        field: "departureDate",
        rule: "must be a real calendar date in YYYY-MM-DD form",
      });
    }
  }

  if (command.roomId !== undefined) {
    if (isRoomUuid(command.roomId)) {
      roomId = command.roomId.toLowerCase();
    } else {
      issues.push({ field: "roomId", rule: "must be a valid identifier" });
    }
  }

  if (
    command.confirmTotalChange !== undefined &&
    typeof command.confirmTotalChange !== "boolean"
  ) {
    issues.push({
      field: "confirmTotalChange",
      rule: "must be true or false",
    });
  }

  if (issues.length > 0) {
    throw new BookingValidationError(issues);
  }

  return {
    arrivalDate,
    departureDate,
    roomId,
    confirmTotalChange: command.confirmTotalChange === true,
  };
}

/** Input for extending a confirmed or checked-in Booking's departure. */
export interface ExtendBookingCommand {
  /** New departure; must be strictly later than the current departure. */
  readonly departureDate: string;
  /**
   * Explicit approval of the increased accommodation total. Required (and
   * only honored) at commit; the review ignores it.
   */
  readonly confirmTotalChange?: boolean;
}

/** Everything the extension review and confirmation pages need. */
export interface BookingExtensionReview {
  readonly bookingId: string;
  readonly bookingReference: string;
  readonly status: BookingStatus;
  readonly currencyCode: string;
  readonly businessDate: string;
  readonly arrivalDate: string;
  readonly roomId: string;
  readonly roomNumber: string;
  readonly previousDepartureDate: string;
  readonly newDepartureDate: string;
  /** Always `["departureDate"]`. */
  readonly changedFields: readonly AuditChangedField[];
  /** Existing snapshots, which an extension never changes. */
  readonly existingNights: readonly ModificationNight[];
  /** Nights `[previousDeparture, newDeparture)` priced at review time. */
  readonly addedNights: readonly ModificationNight[];
  readonly previousTotal: string;
  readonly newTotal: string;
  /** Always true: an extension always adds at least one priced Night. */
  readonly totalChanged: boolean;
  /** Always true: commit requires `confirmTotalChange: true`. */
  readonly confirmationRequired: boolean;
  /** Sum of all existing Payments, which an extension never changes. */
  readonly paymentTotal: string;
  /** `max(newTotal - paymentTotal, 0)`. */
  readonly outstandingBalance: string;
  /** `max(paymentTotal - newTotal, 0)`. */
  readonly overpaymentAmount: string;
}

/** Result of a committed extension. */
export interface BookingExtensionOutcome {
  readonly booking: Booking;
  readonly review: BookingExtensionReview;
}

interface ValidatedExtendCommand {
  readonly departureDate: string;
  readonly confirmTotalChange: boolean;
}

interface ExtensionEvaluation {
  readonly review: BookingExtensionReview;
  readonly addedNights: readonly ModificationNight[];
  readonly newTotal: string;
}

const EXTENSION_COMMAND_FIELDS = [
  "departureDate",
  "confirmTotalChange",
] as const;
const EXTENDABLE_STATUSES: readonly BookingStatus[] = [
  "confirmed",
  "checked_in",
];
const MILLISECONDS_PER_DAY = 86_400_000;

function validateExtensionCommand(command: unknown): ValidatedExtendCommand {
  const issues: BookingFieldIssue[] = [];

  if (!isRecord(command)) {
    throw new BookingValidationError([
      { field: "extension", rule: "an extension request is required" },
    ]);
  }

  for (const key of Object.keys(command)) {
    if (!(EXTENSION_COMMAND_FIELDS as readonly string[]).includes(key)) {
      issues.push({ field: key, rule: "is not an allowed field" });
    }
  }

  let departureDate = "";

  if (isCanonicalDate(command.departureDate)) {
    departureDate = command.departureDate;
  } else {
    issues.push({
      field: "departureDate",
      rule: "must be a real calendar date in YYYY-MM-DD form",
    });
  }

  if (
    command.confirmTotalChange !== undefined &&
    typeof command.confirmTotalChange !== "boolean"
  ) {
    issues.push({
      field: "confirmTotalChange",
      rule: "must be true or false",
    });
  }

  if (issues.length > 0) {
    throw new BookingValidationError(issues);
  }

  return {
    departureDate,
    confirmTotalChange: command.confirmTotalChange === true,
  };
}

function nightsBetween(from: string, to: string): number {
  const utc = (value: string): number =>
    Date.UTC(
      Number(value.slice(0, 4)),
      Number(value.slice(5, 7)) - 1,
      Number(value.slice(8, 10)),
    );

  return (utc(to) - utc(from)) / MILLISECONDS_PER_DAY;
}

function toMinorUnits(value: unknown, label: string): number {
  const match =
    typeof value === "string" ? MONEY_PATTERN.exec(value.trim()) : null;

  if (match === null) {
    throw new Error(`A stored ${label} is not an exact decimal value.`);
  }

  const major = Number(match[1].replace(/^0+(?=[0-9])/, ""));
  const minorUnits = major * 100 + Number((match[2] ?? "").padEnd(2, "0"));

  if (!Number.isSafeInteger(minorUnits)) {
    throw new Error(`A stored ${label} is outside the safe range.`);
  }

  return minorUnits;
}

function dateOnly(value: unknown, label: string): string {
  if (!isCanonicalDate(value)) {
    throw new Error(`A stored ${label} is not a canonical date.`);
  }

  return value;
}

/**
 * Input for an early check-out. The actual departure is always the
 * server-derived Business_Date, so no date is accepted from the client.
 */
export interface EarlyCheckOutCommand {
  /**
   * Explicit approval of the reduced accommodation total. Required (and only
   * honored) at commit; the review ignores it.
   */
  readonly confirmTotalChange?: boolean;
}

/** Everything the early check-out review and confirmation pages need. */
export interface EarlyCheckOutReview {
  /** The guest is leaving on the arrival day; the first night is charged. */
  readonly sameDay: boolean;
  readonly bookingId: string;
  readonly bookingReference: string;
  /** Status before commit; always `checked_in`. */
  readonly status: BookingStatus;
  readonly currencyCode: string;
  /** Server-derived Business_Date, which becomes the actual departure. */
  readonly businessDate: string;
  readonly arrivalDate: string;
  readonly roomId: string;
  readonly roomNumber: string;
  readonly previousDepartureDate: string;
  /** Equals `businessDate`. */
  readonly newDepartureDate: string;
  /** Always `["status", "departureDate"]`. */
  readonly changedFields: readonly AuditChangedField[];
  /** Snapshots dated before the Business_Date, which stay on the Booking. */
  readonly retainedNights: readonly ModificationNight[];
  /** Snapshots dated on or after the Business_Date, which are deleted. */
  readonly removedNights: readonly ModificationNight[];
  readonly previousTotal: string;
  /** Sum of the retained snapshots. */
  readonly newTotal: string;
  readonly totalChanged: boolean;
  /** Always true: commit requires `confirmTotalChange: true`. */
  readonly confirmationRequired: boolean;
  /** Sum of all existing Payments, which early check-out never changes. */
  readonly paymentTotal: string;
  /** `max(newTotal - paymentTotal, 0)`. */
  readonly outstandingBalance: string;
  /** `max(paymentTotal - newTotal, 0)`; settled manually, never refunded. */
  readonly overpaymentAmount: string;
}

/** Result of a committed early check-out. */
export interface EarlyCheckOutOutcome {
  readonly booking: Booking;
  readonly review: EarlyCheckOutReview;
}

interface ValidatedEarlyCheckOutCommand {
  readonly confirmTotalChange: boolean;
}

interface EarlyCheckOutEvaluation {
  readonly review: EarlyCheckOutReview;
  readonly newTotal: string;
}

const EARLY_CHECK_OUT_COMMAND_FIELDS = ["confirmTotalChange"] as const;

function validateEarlyCheckOutCommand(
  command: unknown,
): ValidatedEarlyCheckOutCommand {
  const issues: BookingFieldIssue[] = [];

  if (!isRecord(command)) {
    throw new BookingValidationError([
      {
        field: "earlyCheckOut",
        rule: "an early check-out request is required",
      },
    ]);
  }

  for (const key of Object.keys(command)) {
    if (!(EARLY_CHECK_OUT_COMMAND_FIELDS as readonly string[]).includes(key)) {
      issues.push({ field: key, rule: "is not an allowed field" });
    }
  }

  if (
    command.confirmTotalChange !== undefined &&
    typeof command.confirmTotalChange !== "boolean"
  ) {
    issues.push({
      field: "confirmTotalChange",
      rule: "must be true or false",
    });
  }

  if (issues.length > 0) {
    throw new BookingValidationError(issues);
  }

  return { confirmTotalChange: command.confirmTotalChange === true };
}

/**
 * Date and Room changes for a `confirmed` Booking.
 *
 * `reviewModification` is read-only and takes no lock; it computes the
 * proposed stay, repriced Nights, totals, and resulting balance. 
 * `commitModification` runs inside InventoryLockService's transaction (old
 * and new Room rows in ascending UUID order, then the Booking row), repeats
 * every validation and the full-interval availability check under those
 * locks, reprices all Nights with `BookingService.priceStay` at approval
 * time, replaces the nightly snapshots and accommodation total, and records
 * the Audit_Event through the same EntityManager. Payments are only read.
 * Any failure rolls back the entire transaction, leaving snapshots intact.
 */
@Injectable()
export class BookingModificationService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @InjectRepository(Booking)
    private readonly bookings: Repository<Booking>,
    private readonly inventoryLocks: InventoryLockService,
    private readonly availability: AvailabilityService,
    private readonly bookingService: BookingService,
    private readonly payments: PaymentService,
    private readonly propertySettings: PropertySettingsService,
    private readonly audit: AuditService,
    @Inject(SERVER_CLOCK)
    private readonly serverClock: ServerClock,
  ) {}

  /** Read-only preview of a date and/or Room change. Mutates nothing. */
  async reviewModification(
    bookingId: string,
    command: ModifyBookingCommand,
  ): Promise<BookingModificationReview> {
    const id = requireBookingId(bookingId);
    const validated = validateCommand(command);
    const businessDate = await this.propertySettings.getBusinessDate();
    const booking = await this.bookings.findOne({ where: { id } });

    if (booking === null) {
      throw new BookingModificationNotFoundError();
    }

    const evaluation = await this.evaluate(
      this.dataSource.manager,
      booking,
      validated,
      businessDate,
      false,
    );

    return evaluation.review;
  }

  /**
   * Applies a date and/or Room change. When the accommodation total changes,
   * `confirmTotalChange` must be `true`; otherwise HTTP 409 is returned and
   * nothing is written.
   */
  async commitModification(
    bookingId: string,
    command: ModifyBookingCommand,
    actorContext: BookingActorContext,
  ): Promise<BookingModificationOutcome> {
    const id = requireBookingId(bookingId);
    const validated = validateCommand(command);
    const actor = resolveActor(actorContext);
    const sourceIp = resolveSourceIp(actorContext);
    const now = this.serverClock.now();
    const businessDate = await this.propertySettings.getBusinessDate();

    const current = await this.bookings.findOne({
      where: { id },
      select: { id: true, roomId: true },
    });

    if (current === null) {
      throw new BookingModificationNotFoundError();
    }

    const originalRoomId = current.roomId;
    const targetRoomId = validated.roomId ?? originalRoomId;

    return this.inventoryLocks.runWithInventoryLocks(
      [originalRoomId, targetRoomId],
      id,
      async (manager) => {
        const booking = await manager.findOne(Booking, {
          where: { id },
          lock: { mode: "pessimistic_write" },
        });

        if (booking === null) {
          throw new BookingModificationNotFoundError();
        }
        if (booking.roomId !== originalRoomId) {
          throw new BookingModificationConflictError(
            "BOOKING_MODIFICATION_CHANGED",
            "The booking changed while the request was being processed. Try again.",
          );
        }

        const { review, nights, newTotal } = await this.evaluate(
          manager,
          booking,
          validated,
          businessDate,
          true,
        );

        if (review.confirmationRequired && !validated.confirmTotalChange) {
          throw new BookingModificationConflictError(
            "BOOKING_TOTAL_CHANGE_UNCONFIRMED",
            "This change alters the accommodation total. Review and confirm the new total to continue.",
          );
        }

        await manager.delete(BookingNightlyRate, { bookingId: booking.id });
        const snapshots = nights.map((night) => {
          const snapshot = new BookingNightlyRate();
          snapshot.bookingId = booking.id;
          snapshot.stayDate = night.stayDate;
          snapshot.nightlyRate = night.nightlyRate;
          return snapshot;
        });
        await manager.save(snapshots);

        booking.arrivalDate = review.newArrivalDate;
        booking.departureDate = review.newDepartureDate;
        if (review.newRoomId !== booking.roomId) {
          booking.agreedNightlyRate = null;
          const rule = standardTaxRule(parseTaxRule(booking.taxRule));
          booking.taxRule = rule === null ? null : JSON.stringify(rule);
        }
        booking.roomId = review.newRoomId;
        booking.accommodationTotal = newTotal;
        booking.updatedByStaffAccountId = actor.staffAccountId;
        booking.updatedAt = new Date(now.getTime());
        await manager.save(booking);

        const changed = new Set<string>(review.changedFields);

        await this.audit.record(
          {
            action: AuditAction.BookingModified,
            outcome: AuditOutcome.Success,
            sourceIp,
            actorStaffAccountId: actor.staffAccountId,
            actorLoginIdentifier: actor.loginIdentifier,
            occurredAt: now,
            metadata: {
              bookingId: booking.id,
              bookingReference: booking.bookingReference,
              guestId: booking.guestId,
              roomId: review.newRoomId,
              changedFields: [...review.changedFields],
              ...(changed.has("arrivalDate")
                ? {
                    previousArrivalDate: review.previousArrivalDate,
                    newArrivalDate: review.newArrivalDate,
                  }
                : {}),
              ...(changed.has("departureDate")
                ? {
                    previousDepartureDate: review.previousDepartureDate,
                    newDepartureDate: review.newDepartureDate,
                  }
                : {}),
              ...(changed.has("roomId")
                ? {
                    previousRoomId: review.previousRoomId,
                    newRoomId: review.newRoomId,
                  }
                : {}),
            },
          },
          manager,
        );

        return { booking, review };
      },
    );
  }

  /**
   * Read-only preview of extending a `confirmed` or `checked_in` Booking.
   * Prices only the added Nights and takes no lock. Mutates nothing.
   */
  async reviewExtension(
    bookingId: string,
    command: ExtendBookingCommand,
  ): Promise<BookingExtensionReview> {
    const id = requireBookingId(bookingId);
    const validated = validateExtensionCommand(command);
    const businessDate = await this.propertySettings.getBusinessDate();
    const booking = await this.bookings.findOne({ where: { id } });

    if (booking === null) {
      throw new BookingModificationNotFoundError();
    }

    const evaluation = await this.evaluateExtension(
      this.dataSource.manager,
      booking,
      validated,
      businessDate,
      false,
    );

    return evaluation.review;
  }

  /**
   * Extends the departure date. Locks the Room, then the Booking, repeats
   * every check (including full-interval availability) under those locks,
   * appends snapshots for the added Nights only, updates the accommodation
   * total, and records the Audit_Event in the same transaction. Existing
   * snapshots and Payments are untouched. `confirmTotalChange` must be
   * `true`; otherwise HTTP 409 is returned and nothing is written.
   */
  async commitExtension(
    bookingId: string,
    command: ExtendBookingCommand,
    actorContext: BookingActorContext,
  ): Promise<BookingExtensionOutcome> {
    const id = requireBookingId(bookingId);
    const validated = validateExtensionCommand(command);
    const actor = resolveActor(actorContext);
    const sourceIp = resolveSourceIp(actorContext);
    const now = this.serverClock.now();
    const businessDate = await this.propertySettings.getBusinessDate();

    const current = await this.bookings.findOne({
      where: { id },
      select: { id: true, roomId: true },
    });

    if (current === null) {
      throw new BookingModificationNotFoundError();
    }

    const originalRoomId = current.roomId;

    return this.inventoryLocks.runWithInventoryLocks(
      [originalRoomId],
      id,
      async (manager) => {
        const booking = await manager.findOne(Booking, {
          where: { id },
          lock: { mode: "pessimistic_write" },
        });

        if (booking === null) {
          throw new BookingModificationNotFoundError();
        }
        if (booking.roomId !== originalRoomId) {
          throw new BookingModificationConflictError(
            "BOOKING_MODIFICATION_CHANGED",
            "The booking changed while the request was being processed. Try again.",
          );
        }

        const { review, addedNights, newTotal } =
          await this.evaluateExtension(
            manager,
            booking,
            validated,
            businessDate,
            true,
          );

        if (!validated.confirmTotalChange) {
          throw new BookingModificationConflictError(
            "BOOKING_TOTAL_CHANGE_UNCONFIRMED",
            "This extension increases the accommodation total. Review and confirm the new total to continue.",
          );
        }

        const snapshots = addedNights.map((night) => {
          const snapshot = new BookingNightlyRate();
          snapshot.bookingId = booking.id;
          snapshot.stayDate = night.stayDate;
          snapshot.nightlyRate = night.nightlyRate;
          return snapshot;
        });
        await manager.save(snapshots);

        booking.departureDate = review.newDepartureDate;
        booking.accommodationTotal = newTotal;
        booking.updatedByStaffAccountId = actor.staffAccountId;
        booking.updatedAt = new Date(now.getTime());
        await manager.save(booking);

        await this.audit.record(
          {
            action: AuditAction.BookingModified,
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
              changedFields: ["departureDate"],
              previousDepartureDate: review.previousDepartureDate,
              newDepartureDate: review.newDepartureDate,
            },
          },
          manager,
        );

        return { booking, review };
      },
    );
  }

  /**
   * Shared extension validation, full-interval availability, pricing of
   * the added Nights, and balance projection used by review and commit.
   */
  private async evaluateExtension(
    manager: EntityManager,
    booking: Booking,
    command: ValidatedExtendCommand,
    businessDate: string,
    locked: boolean,
  ): Promise<ExtensionEvaluation> {
    if (!EXTENDABLE_STATUSES.includes(booking.status)) {
      throw new BookingModificationConflictError(
        "BOOKING_MODIFICATION_STATUS_INVALID",
        "Only a confirmed or checked-in booking can be extended.",
      );
    }

    const arrivalDate = dateOnly(booking.arrivalDate, "arrival date");
    const previousDepartureDate = dateOnly(
      booking.departureDate,
      "departure date",
    );
    const newDepartureDate = command.departureDate;

    if (newDepartureDate <= previousDepartureDate) {
      throw new BookingValidationError([
        {
          field: "departureDate",
          rule: "must be later than the current departure date",
        },
      ]);
    }

    const issues: BookingFieldIssue[] = [];
    const totalNights = validateStayDates(
      arrivalDate,
      newDepartureDate,
      issues,
    );

    if (issues.length > 0 || totalNights === null) {
      throw new BookingValidationError(issues);
    }

    const addedCount = nightsBetween(previousDepartureDate, newDepartureDate);
    const room = await manager.findOne(Room, { where: { id: booking.roomId } });

    if (room === null) {
      throw new BookingRoomNotFoundError();
    }
    if (room.isActive !== true) {
      throw new BookingRoomInactiveError();
    }

    const overlaps = locked
      ? await this.availability.findOverlappingBookingsForUpdate(
          booking.roomId,
          arrivalDate,
          newDepartureDate,
          { manager, excludeBookingId: booking.id },
        )
      : await this.availability.findOverlappingBookings(
          booking.roomId,
          arrivalDate,
          newDepartureDate,
          { manager, excludeBookingId: booking.id },
        );

    if (overlaps.length > 0) {
      throw new BookingInventoryConflictError();
    }

    const priced = await this.bookingService.priceStay(
      manager,
      room,
      previousDepartureDate,
      newDepartureDate,
      addedCount,
      parseTaxRule(booking.taxRule),
      booking.agreedNightlyRate,
    );
    const addedNights = priced.nights.map((night) =>
      Object.freeze({
        stayDate: night.stayDate,
        nightlyRate: night.nightlyRate,
      }),
    );

    const existingRates = await manager.find(BookingNightlyRate, {
      where: { bookingId: booking.id },
      order: { stayDate: "ASC" },
    });
    const existingNights = existingRates.map((rate) =>
      Object.freeze({
        stayDate: dateOnly(rate.stayDate, "night date"),
        nightlyRate: formatMinorUnits(
          toMinorUnits(rate.nightlyRate, "nightly rate"),
        ),
      }),
    );

    const previousTotalMinor = toMinorUnits(
      booking.accommodationTotal,
      "accommodation total",
    );
    const newTotal = formatMinorUnits(
      previousTotalMinor + priced.totalMinorUnits,
    );
    const balance = await this.payments.projectBalanceWithin(manager, {
      id: booking.id,
      currencyCode: booking.currencyCode,
      status: booking.status,
      accommodationTotal: newTotal,
      assessedCancellationCharge: booking.assessedCancellationCharge,
    });

    const review: BookingExtensionReview = Object.freeze({
      bookingId: booking.id,
      bookingReference: booking.bookingReference,
      status: booking.status,
      currencyCode: booking.currencyCode,
      businessDate,
      arrivalDate,
      roomId: booking.roomId,
      roomNumber: room.roomNumber,
      previousDepartureDate,
      newDepartureDate,
      changedFields: Object.freeze<AuditChangedField[]>(["departureDate"]),
      existingNights: Object.freeze(existingNights),
      addedNights: Object.freeze(addedNights),
      previousTotal: formatMinorUnits(previousTotalMinor),
      newTotal,
      totalChanged: true,
      confirmationRequired: true,
      paymentTotal: balance.paymentTotal,
      outstandingBalance: balance.outstandingBalance,
      overpaymentAmount: balance.overpaymentAmount,
    });

    return { review, addedNights, newTotal };
  }

  /**
   * Shared validation, availability, repricing, and balance projection.
   * `locked` selects the locking overlap check used by writers; the review
   * uses the non-locking read.
   */
  private async evaluate(
    manager: EntityManager,
    booking: Booking,
    command: ValidatedModifyCommand,
    businessDate: string,
    locked: boolean,
  ): Promise<Evaluation> {
    if (booking.status !== "confirmed") {
      throw new BookingModificationConflictError(
        "BOOKING_MODIFICATION_STATUS_INVALID",
        "Only a confirmed booking can have its dates or room changed.",
      );
    }

    const previousArrivalDate = dateOnly(booking.arrivalDate, "arrival date");
    const previousDepartureDate = dateOnly(
      booking.departureDate,
      "departure date",
    );
    const newArrivalDate = command.arrivalDate ?? previousArrivalDate;
    const newDepartureDate = command.departureDate ?? previousDepartureDate;
    const newRoomId = command.roomId ?? booking.roomId;

    const changedFields: AuditChangedField[] = [];
    if (newArrivalDate !== previousArrivalDate) {
      changedFields.push("arrivalDate");
    }
    if (newDepartureDate !== previousDepartureDate) {
      changedFields.push("departureDate");
    }
    if (newRoomId !== booking.roomId) {
      changedFields.push("roomId");
    }

    const issues: BookingFieldIssue[] = [];

    if (changedFields.length === 0) {
      throw new BookingValidationError([
        {
          field: "modification",
          rule: "must change the arrival date, departure date, or room",
        },
      ]);
    }

    const datesChanged =
      changedFields.includes("arrivalDate") ||
      changedFields.includes("departureDate");

    if (datesChanged && newArrivalDate < businessDate) {
      issues.push({
        field: "arrivalDate",
        rule: "must be on or after the business date",
      });
    }

    const nightCount = validateStayDates(
      newArrivalDate,
      newDepartureDate,
      issues,
    );

    if (issues.length > 0 || nightCount === null) {
      throw new BookingValidationError(issues);
    }

    const room = await manager.findOne(Room, { where: { id: newRoomId } });

    if (room === null) {
      throw new BookingRoomNotFoundError();
    }
    if (room.isActive !== true) {
      throw new BookingRoomInactiveError();
    }
    if (booking.adultCount + booking.childCount > room.capacity) {
      throw new BookingValidationError([
        {
          field: "roomId",
          rule: "room capacity must not be lower than the booking's adult and child count",
        },
      ]);
    }

    const overlaps = locked
      ? await this.availability.findOverlappingBookingsForUpdate(
          newRoomId,
          newArrivalDate,
          newDepartureDate,
          { manager, excludeBookingId: booking.id },
        )
      : await this.availability.findOverlappingBookings(
          newRoomId,
          newArrivalDate,
          newDepartureDate,
          { manager, excludeBookingId: booking.id },
        );

    if (overlaps.length > 0) {
      throw new BookingInventoryConflictError();
    }

    const priced = await this.bookingService.priceStay(
      manager,
      room,
      newArrivalDate,
      newDepartureDate,
      nightCount,
      newRoomId === booking.roomId
        ? parseTaxRule(booking.taxRule)
        : standardTaxRule(parseTaxRule(booking.taxRule)),
      newRoomId === booking.roomId ? booking.agreedNightlyRate : null,
    );
    let newNights = priced.nights.map((night) =>
      Object.freeze({
        stayDate: night.stayDate,
        nightlyRate: night.nightlyRate,
      }),
    );

    const previousRoom =
      newRoomId === booking.roomId
        ? room
        : await manager.findOne(Room, { where: { id: booking.roomId } });
    const previousRates = await manager.find(BookingNightlyRate, {
      where: { bookingId: booking.id },
      order: { stayDate: "ASC" },
    });
    const previousNights = previousRates.map((rate) =>
      Object.freeze({
        stayDate: dateOnly(rate.stayDate, "night date"),
        nightlyRate: formatMinorUnits(
          toMinorUnits(rate.nightlyRate, "nightly rate"),
        ),
      }),
    );

    const previousTotalMinor = toMinorUnits(
      booking.accommodationTotal,
      "accommodation total",
    );
    // The same number of nights in the same room costs what was agreed.
    const keepsAgreed =
      booking.agreedNightlyRate !== null &&
      booking.agreedNightlyRate !== undefined &&
      newRoomId === booking.roomId &&
      previousNights.length === newNights.length;
    if (keepsAgreed) {
      newNights = newNights.map((night, index) =>
        Object.freeze({ ...night, nightlyRate: previousNights[index].nightlyRate }),
      );
    }
    const newTotalAmount = keepsAgreed
      ? formatMinorUnits(previousTotalMinor)
      : priced.accommodationTotal;
    const totalChanged = !keepsAgreed && previousTotalMinor !== priced.totalMinorUnits;
    const balance = await this.payments.projectBalanceWithin(manager, {
      id: booking.id,
      currencyCode: booking.currencyCode,
      status: booking.status,
      accommodationTotal: newTotalAmount,
      assessedCancellationCharge: booking.assessedCancellationCharge,
    });

    const review: BookingModificationReview = Object.freeze({
      bookingId: booking.id,
      bookingReference: booking.bookingReference,
      status: booking.status,
      currencyCode: booking.currencyCode,
      businessDate,
      previousArrivalDate,
      newArrivalDate,
      previousDepartureDate,
      newDepartureDate,
      previousRoomId: booking.roomId,
      previousRoomNumber: previousRoom?.roomNumber ?? "",
      newRoomId,
      newRoomNumber: room.roomNumber,
      changedFields: Object.freeze(changedFields),
      previousNights: Object.freeze(previousNights),
      newNights: Object.freeze(newNights),
      previousTotal: formatMinorUnits(previousTotalMinor),
      newTotal: newTotalAmount,
      totalChanged,
      confirmationRequired: totalChanged,
      paymentTotal: balance.paymentTotal,
      outstandingBalance: balance.outstandingBalance,
      overpaymentAmount: balance.overpaymentAmount,
    });

    return { review, nights: newNights, newTotal: newTotalAmount };
  }

  /**
   * Read-only preview of an early check-out for a `checked_in` Booking. The
   * actual departure is the server-derived Business_Date. Takes no lock and
   * mutates nothing.
   */
  async reviewEarlyCheckOut(bookingId: string): Promise<EarlyCheckOutReview> {
    const id = requireBookingId(bookingId);
    const businessDate = await this.propertySettings.getBusinessDate();
    const booking = await this.bookings.findOne({ where: { id } });

    if (booking === null) {
      throw new BookingModificationNotFoundError();
    }

    const evaluation = await this.evaluateEarlyCheckOut(
      this.dataSource.manager,
      booking,
      businessDate,
    );

    return evaluation.review;
  }

  /**
   * Checks the guest out early. Locks the Room, then the Booking, repeats
   * every check under those locks, deletes the nightly snapshots dated on or
   * after the Business_Date, recalculates the accommodation total from the
   * retained snapshots, sets the departure to the Business_Date, moves the
   * Booking to `checked_out`, and records the Audit_Event in the same
   * transaction. Inventory is released only when that transaction commits,
   * because occupancy is derived from status. Payments are never changed, so
   * any resulting Overpayment_Amount is preserved for manual settlement.
   * `confirmTotalChange` must be `true`; otherwise HTTP 409 is returned and
   * nothing is written.
   */
  async commitEarlyCheckOut(
    bookingId: string,
    command: EarlyCheckOutCommand,
    actorContext: BookingActorContext,
  ): Promise<EarlyCheckOutOutcome> {
    const id = requireBookingId(bookingId);
    const validated = validateEarlyCheckOutCommand(command);
    const actor = resolveActor(actorContext);
    const sourceIp = resolveSourceIp(actorContext);
    const now = this.serverClock.now();
    const businessDate = await this.propertySettings.getBusinessDate();

    const current = await this.bookings.findOne({
      where: { id },
      select: { id: true, roomId: true },
    });

    if (current === null) {
      throw new BookingModificationNotFoundError();
    }

    const originalRoomId = current.roomId;

    return this.inventoryLocks.runWithInventoryLocks(
      [originalRoomId],
      id,
      async (manager) => {
        const booking = await manager.findOne(Booking, {
          where: { id },
          lock: { mode: "pessimistic_write" },
        });

        if (booking === null) {
          throw new BookingModificationNotFoundError();
        }
        if (booking.roomId !== originalRoomId) {
          throw new BookingModificationConflictError(
            "BOOKING_MODIFICATION_CHANGED",
            "The booking changed while the request was being processed. Try again.",
          );
        }

        const { review, newTotal } = await this.evaluateEarlyCheckOut(
          manager,
          booking,
          businessDate,
        );

        if (!validated.confirmTotalChange) {
          throw new BookingModificationConflictError(
            "BOOKING_TOTAL_CHANGE_UNCONFIRMED",
            "Early check-out reduces the accommodation total. Review and confirm the new total to continue.",
          );
        }

        await manager.delete(BookingNightlyRate, {
          bookingId: booking.id,
          stayDate: MoreThanOrEqual(review.newDepartureDate),
        });

        booking.departureDate = review.newDepartureDate;
        booking.accommodationTotal = newTotal;
        booking.status = "checked_out";
        booking.checkedOutAt = new Date(now.getTime());
        booking.updatedByStaffAccountId = actor.staffAccountId;
        booking.updatedAt = new Date(now.getTime());
        await manager.save(booking);

        await this.audit.record(
          {
            action: AuditAction.BookingCheckedOut,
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
              changedFields: [...review.changedFields],
              previousBookingStatus: review.status,
              newBookingStatus: "checked_out",
              previousDepartureDate: review.previousDepartureDate,
              newDepartureDate: review.newDepartureDate,
            },
          },
          manager,
        );

        return { booking, review };
      },
    );
  }

  /**
   * Shared early check-out validation, snapshot split, and balance
   * projection used by review and commit.
   */
  private async evaluateEarlyCheckOut(
    manager: EntityManager,
    booking: Booking,
    businessDate: string,
  ): Promise<EarlyCheckOutEvaluation> {
    if (booking.status !== "checked_in") {
      throw new BookingModificationConflictError(
        "BOOKING_MODIFICATION_STATUS_INVALID",
        "Only a checked-in booking can be checked out early.",
      );
    }

    const arrivalDate = dateOnly(booking.arrivalDate, "arrival date");
    const previousDepartureDate = dateOnly(
      booking.departureDate,
      "departure date",
    );

    if (businessDate >= previousDepartureDate) {
      throw new BookingModificationConflictError(
        "BOOKING_EARLY_CHECK_OUT_DATE_INVALID",
        "Early check-out is only allowed before the scheduled departure date. Use normal check-out on or after the departure date.",
      );
    }
    if (businessDate < arrivalDate) {
      throw new BookingModificationConflictError(
        "BOOKING_EARLY_CHECK_OUT_DATE_INVALID",
        "Early check-out is not allowed before the arrival date.",
      );
    }
    // A stay is at least one night: leaving on the arrival day keeps the first
    // night, so the recorded departure is the day after arrival.
    const sameDay = businessDate === arrivalDate;
    const newDepartureDate = sameDay ? enumerateNights(arrivalDate, 2)[1] : businessDate;

    const room = await manager.findOne(Room, { where: { id: booking.roomId } });

    if (room === null) {
      throw new BookingRoomNotFoundError();
    }

    const rates = await manager.find(BookingNightlyRate, {
      where: { bookingId: booking.id },
      order: { stayDate: "ASC" },
    });
    const retainedNights: ModificationNight[] = [];
    const removedNights: ModificationNight[] = [];
    let retainedMinor = 0;

    for (const rate of rates) {
      const stayDate = dateOnly(rate.stayDate, "night date");
      const minor = toMinorUnits(rate.nightlyRate, "nightly rate");
      const night = Object.freeze({
        stayDate,
        nightlyRate: formatMinorUnits(minor),
      });

      if (stayDate < newDepartureDate) {
        retainedNights.push(night);
        retainedMinor += nightTax(minor, parseTaxRule(booking.taxRule)).total;
      } else {
        removedNights.push(night);
      }
    }

    const previousTotalMinor = toMinorUnits(
      booking.accommodationTotal,
      "accommodation total",
    );
    const newTotal = formatMinorUnits(retainedMinor);
    const balance = await this.payments.projectBalanceWithin(manager, {
      id: booking.id,
      currencyCode: booking.currencyCode,
      status: "checked_out",
      accommodationTotal: newTotal,
      assessedCancellationCharge: booking.assessedCancellationCharge,
    });

    const review: EarlyCheckOutReview = Object.freeze({
      bookingId: booking.id,
      bookingReference: booking.bookingReference,
      status: booking.status,
      currencyCode: booking.currencyCode,
      businessDate,
      arrivalDate,
      roomId: booking.roomId,
      roomNumber: room.roomNumber,
      previousDepartureDate,
      newDepartureDate,
      sameDay,
      changedFields: Object.freeze<AuditChangedField[]>(
        newDepartureDate === previousDepartureDate
          ? ["status"]
          : ["status", "departureDate"],
      ),
      retainedNights: Object.freeze(retainedNights),
      removedNights: Object.freeze(removedNights),
      previousTotal: formatMinorUnits(previousTotalMinor),
      newTotal,
      totalChanged: previousTotalMinor !== retainedMinor,
      confirmationRequired: true,
      paymentTotal: balance.paymentTotal,
      outstandingBalance: balance.outstandingBalance,
      overpaymentAmount: balance.overpaymentAmount,
    });

    return { review, newTotal };
  }
}

export { BookingModificationService as BookingModificationsService };
