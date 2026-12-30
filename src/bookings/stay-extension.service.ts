import { parseTaxRule } from "../billing/tax";
import { Inject, Injectable } from "@nestjs/common";
import { InjectDataSource, InjectRepository } from "@nestjs/typeorm";
import { DataSource, EntityManager, Repository } from "typeorm";

import { AuditAction, AuditChangedField, AuditService } from "../audit/audit.service";
import { AuditOutcome } from "../audit/audit-event.entity";
import { PaymentService } from "../payments/payment.service";
import { PropertySettingsService } from "../property/property-settings.service";
import { SERVER_CLOCK, ServerClock } from "../property/server-clock";
import { Room } from "../rooms/room.entity";
import { AvailabilityService } from "./availability.service";
import { BookingModificationConflictError, BookingModificationNotFoundError } from "./booking-modification.errors";
import {
  BookingExtensionOutcome,
  BookingExtensionReview,
  ExtendBookingCommand,
  ModificationNight,
} from "./booking-modification.models";
import {
  dateOnly,
  nightsBetween,
  requireBookingId,
  toMinorUnits,
  validateExtensionCommand,
  ValidatedExtendCommand,
} from "./booking-modification.validation";
import { BookingNightlyRate } from "./booking-nightly-rate.entity";
import {
  BookingActorContext,
  BookingFieldIssue,
  BookingInventoryConflictError,
  BookingRoomInactiveError,
  BookingRoomNotFoundError,
  BookingValidationError,
  formatMinorUnits,
  resolveActor,
  resolveSourceIp,
  validateStayDates,
} from "./booking.service";
import { Booking, BookingStatus } from "./booking.entity";
import { InventoryLockService } from "./inventory-lock.service";
import { StayPricingService } from "./stay-pricing.service";

const EXTENDABLE_STATUSES: readonly BookingStatus[] = ["confirmed", "checked_in"];

interface ExtensionEvaluation {
  readonly review: BookingExtensionReview;
  readonly addedNights: readonly ModificationNight[];
  readonly newTotal: string;
}

@Injectable()
export class StayExtensionService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @InjectRepository(Booking)
    private readonly bookings: Repository<Booking>,
    private readonly inventoryLocks: InventoryLockService,
    private readonly availability: AvailabilityService,
    private readonly stayPricing: StayPricingService,
    private readonly payments: PaymentService,
    private readonly propertySettings: PropertySettingsService,
    private readonly audit: AuditService,
    @Inject(SERVER_CLOCK)
    private readonly serverClock: ServerClock,
  ) {}

  async reviewExtension(bookingId: string, command: ExtendBookingCommand): Promise<BookingExtensionReview> {
    const id = requireBookingId(bookingId);
    const validated = validateExtensionCommand(command);
    const businessDate = await this.propertySettings.getBusinessDate();
    const booking = await this.bookings.findOne({ where: { id } });
    if (booking === null) throw new BookingModificationNotFoundError();
    const evaluation = await this.evaluate(this.dataSource.manager, booking, validated, businessDate, false);
    return evaluation.review;
  }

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
    if (current === null) throw new BookingModificationNotFoundError();
    const originalRoomId = current.roomId;

    return this.inventoryLocks.runWithInventoryLocks([originalRoomId], id, async (manager) => {
      const booking = await manager.findOne(Booking, {
        where: { id },
        lock: { mode: "pessimistic_write" },
      });
      if (booking === null) throw new BookingModificationNotFoundError();
      if (booking.roomId !== originalRoomId) {
        throw new BookingModificationConflictError(
          "BOOKING_MODIFICATION_CHANGED",
          "The booking changed while the request was being processed. Try again.",
        );
      }
      const { review, addedNights, newTotal } = await this.evaluate(manager, booking, validated, businessDate, true);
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
    });
  }

  private async evaluate(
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
    const previousDepartureDate = dateOnly(booking.departureDate, "departure date");
    const newDepartureDate = command.departureDate;
    if (newDepartureDate <= previousDepartureDate) {
      throw new BookingValidationError([
        { field: "departureDate", rule: "must be later than the current departure date" },
      ]);
    }
    const issues: BookingFieldIssue[] = [];
    const totalNights = validateStayDates(arrivalDate, newDepartureDate, issues);
    if (issues.length > 0 || totalNights === null) throw new BookingValidationError(issues);
    const addedCount = nightsBetween(previousDepartureDate, newDepartureDate);
    const room = await manager.findOne(Room, { where: { id: booking.roomId } });
    if (room === null) throw new BookingRoomNotFoundError();
    if (room.isActive !== true) throw new BookingRoomInactiveError();
    const overlapOptions = { manager, excludeBookingId: booking.id };
    const overlaps = locked
      ? await this.availability.findOverlappingBookingsForUpdate(
          booking.roomId,
          arrivalDate,
          newDepartureDate,
          overlapOptions,
        )
      : await this.availability.findOverlappingBookings(booking.roomId, arrivalDate, newDepartureDate, overlapOptions);
    if (overlaps.length > 0) throw new BookingInventoryConflictError();
    const priced = await this.stayPricing.priceStay(
      manager,
      room,
      previousDepartureDate,
      newDepartureDate,
      addedCount,
      parseTaxRule(booking.taxRule),
      booking.agreedNightlyRate,
    );
    const addedNights = priced.nights.map((night) =>
      Object.freeze({ stayDate: night.stayDate, nightlyRate: night.nightlyRate }),
    );
    const existingRates = await manager.find(BookingNightlyRate, {
      where: { bookingId: booking.id },
      order: { stayDate: "ASC" },
    });
    const existingNights = existingRates.map((rate) =>
      Object.freeze({
        stayDate: dateOnly(rate.stayDate, "night date"),
        nightlyRate: formatMinorUnits(toMinorUnits(rate.nightlyRate, "nightly rate")),
      }),
    );
    const previousTotalMinor = toMinorUnits(booking.accommodationTotal, "accommodation total");
    const newTotal = formatMinorUnits(previousTotalMinor + priced.totalMinorUnits);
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
}
