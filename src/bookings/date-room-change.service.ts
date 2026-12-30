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
import { standardTaxRule } from "./agreed-price";
import { AvailabilityService } from "./availability.service";
import { BookingModificationConflictError, BookingModificationNotFoundError } from "./booking-modification.errors";
import {
  BookingModificationOutcome,
  BookingModificationReview,
  ModificationNight,
  ModifyBookingCommand,
} from "./booking-modification.models";
import {
  dateOnly,
  requireBookingId,
  toMinorUnits,
  validateModificationCommand,
  ValidatedModifyCommand,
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
import { Booking } from "./booking.entity";
import { InventoryLockService } from "./inventory-lock.service";
import { StayPricingService } from "./stay-pricing.service";

interface ModificationEvaluation {
  readonly review: BookingModificationReview;
  readonly nights: readonly ModificationNight[];
  readonly newTotal: string;
}

@Injectable()
export class DateRoomChangeService {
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

  async reviewModification(bookingId: string, command: ModifyBookingCommand): Promise<BookingModificationReview> {
    const id = requireBookingId(bookingId);
    const validated = validateModificationCommand(command);
    const businessDate = await this.propertySettings.getBusinessDate();
    const booking = await this.bookings.findOne({ where: { id } });
    if (booking === null) throw new BookingModificationNotFoundError();
    const evaluation = await this.evaluate(this.dataSource.manager, booking, validated, businessDate, false);
    return evaluation.review;
  }

  async commitModification(
    bookingId: string,
    command: ModifyBookingCommand,
    actorContext: BookingActorContext,
  ): Promise<BookingModificationOutcome> {
    const id = requireBookingId(bookingId);
    const validated = validateModificationCommand(command);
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
    const targetRoomId = validated.roomId ?? originalRoomId;

    return this.inventoryLocks.runWithInventoryLocks([originalRoomId, targetRoomId], id, async (manager) => {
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
      const { review, nights, newTotal } = await this.evaluate(manager, booking, validated, businessDate, true);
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
            ...(changed.has("roomId") ? { previousRoomId: review.previousRoomId, newRoomId: review.newRoomId } : {}),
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
    command: ValidatedModifyCommand,
    businessDate: string,
    locked: boolean,
  ): Promise<ModificationEvaluation> {
    if (booking.status !== "confirmed") {
      throw new BookingModificationConflictError(
        "BOOKING_MODIFICATION_STATUS_INVALID",
        "Only a confirmed booking can have its dates or room changed.",
      );
    }
    const previousArrivalDate = dateOnly(booking.arrivalDate, "arrival date");
    const previousDepartureDate = dateOnly(booking.departureDate, "departure date");
    const newArrivalDate = command.arrivalDate ?? previousArrivalDate;
    const newDepartureDate = command.departureDate ?? previousDepartureDate;
    const newRoomId = command.roomId ?? booking.roomId;
    const changedFields: AuditChangedField[] = [];
    if (newArrivalDate !== previousArrivalDate) changedFields.push("arrivalDate");
    if (newDepartureDate !== previousDepartureDate) changedFields.push("departureDate");
    if (newRoomId !== booking.roomId) changedFields.push("roomId");
    const issues: BookingFieldIssue[] = [];
    if (changedFields.length === 0) {
      throw new BookingValidationError([
        { field: "modification", rule: "must change the arrival date, departure date, or room" },
      ]);
    }
    const datesChanged = changedFields.includes("arrivalDate") || changedFields.includes("departureDate");
    if (datesChanged && newArrivalDate < businessDate) {
      issues.push({ field: "arrivalDate", rule: "must be on or after the business date" });
    }
    const nightCount = validateStayDates(newArrivalDate, newDepartureDate, issues);
    if (issues.length > 0 || nightCount === null) throw new BookingValidationError(issues);
    const room = await manager.findOne(Room, { where: { id: newRoomId } });
    if (room === null) throw new BookingRoomNotFoundError();
    if (room.isActive !== true) throw new BookingRoomInactiveError();
    if (booking.adultCount + booking.childCount > room.capacity) {
      throw new BookingValidationError([
        {
          field: "roomId",
          rule: "room capacity must not be lower than the booking's adult and child count",
        },
      ]);
    }
    const overlapOptions = { manager, excludeBookingId: booking.id };
    const overlaps = locked
      ? await this.availability.findOverlappingBookingsForUpdate(
          newRoomId,
          newArrivalDate,
          newDepartureDate,
          overlapOptions,
        )
      : await this.availability.findOverlappingBookings(newRoomId, newArrivalDate, newDepartureDate, overlapOptions);
    if (overlaps.length > 0) throw new BookingInventoryConflictError();

    const taxRule = parseTaxRule(booking.taxRule);
    const priced = await this.stayPricing.priceStay(
      manager,
      room,
      newArrivalDate,
      newDepartureDate,
      nightCount,
      newRoomId === booking.roomId ? taxRule : standardTaxRule(taxRule),
      newRoomId === booking.roomId ? booking.agreedNightlyRate : null,
    );
    let newNights = priced.nights.map((night) =>
      Object.freeze({ stayDate: night.stayDate, nightlyRate: night.nightlyRate }),
    );
    const previousRoom =
      newRoomId === booking.roomId ? room : await manager.findOne(Room, { where: { id: booking.roomId } });
    const previousRates = await manager.find(BookingNightlyRate, {
      where: { bookingId: booking.id },
      order: { stayDate: "ASC" },
    });
    const previousNights = previousRates.map((rate) =>
      Object.freeze({
        stayDate: dateOnly(rate.stayDate, "night date"),
        nightlyRate: formatMinorUnits(toMinorUnits(rate.nightlyRate, "nightly rate")),
      }),
    );
    const previousTotalMinor = toMinorUnits(booking.accommodationTotal, "accommodation total");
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
    const newTotalAmount = keepsAgreed ? formatMinorUnits(previousTotalMinor) : priced.accommodationTotal;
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
}
