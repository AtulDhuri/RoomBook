import { nightTax, parseTaxRule } from "../billing/tax";
import { Inject, Injectable } from "@nestjs/common";
import { InjectDataSource, InjectRepository } from "@nestjs/typeorm";
import { DataSource, EntityManager, MoreThanOrEqual, Repository } from "typeorm";

import { AuditAction, AuditChangedField, AuditService } from "../audit/audit.service";
import { AuditOutcome } from "../audit/audit-event.entity";
import { PaymentService } from "../payments/payment.service";
import { PropertySettingsService } from "../property/property-settings.service";
import { SERVER_CLOCK, ServerClock } from "../property/server-clock";
import { Room } from "../rooms/room.entity";
import { BookingModificationConflictError, BookingModificationNotFoundError } from "./booking-modification.errors";
import {
  EarlyCheckOutCommand,
  EarlyCheckOutOutcome,
  EarlyCheckOutReview,
  ModificationNight,
} from "./booking-modification.models";
import {
  dateOnly,
  requireBookingId,
  toMinorUnits,
  validateEarlyCheckOutCommand,
} from "./booking-modification.validation";
import { BookingNightlyRate } from "./booking-nightly-rate.entity";
import {
  BookingActorContext,
  BookingRoomNotFoundError,
  enumerateNights,
  formatMinorUnits,
  resolveActor,
  resolveSourceIp,
} from "./booking.service";
import { Booking } from "./booking.entity";
import { InventoryLockService } from "./inventory-lock.service";

interface EarlyCheckOutEvaluation {
  readonly review: EarlyCheckOutReview;
  readonly newTotal: string;
}

@Injectable()
export class EarlyCheckOutService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @InjectRepository(Booking)
    private readonly bookings: Repository<Booking>,
    private readonly inventoryLocks: InventoryLockService,
    private readonly payments: PaymentService,
    private readonly propertySettings: PropertySettingsService,
    private readonly audit: AuditService,
    @Inject(SERVER_CLOCK)
    private readonly serverClock: ServerClock,
  ) {}

  async reviewEarlyCheckOut(bookingId: string): Promise<EarlyCheckOutReview> {
    const id = requireBookingId(bookingId);
    const businessDate = await this.propertySettings.getBusinessDate();
    const booking = await this.bookings.findOne({ where: { id } });
    if (booking === null) throw new BookingModificationNotFoundError();
    const evaluation = await this.evaluate(this.dataSource.manager, booking, businessDate);
    return evaluation.review;
  }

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
      const { review, newTotal } = await this.evaluate(manager, booking, businessDate);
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
    });
  }

  private async evaluate(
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
    const previousDepartureDate = dateOnly(booking.departureDate, "departure date");
    if (businessDate >= previousDepartureDate) {
      throw new BookingModificationConflictError(
        "BOOKING_EARLY_CHECK_OUT_DATE_INVALID",
        "Early check-out is only allowed before the scheduled departure date. " +
          "Use normal check-out on or after the departure date.",
      );
    }
    if (businessDate < arrivalDate) {
      throw new BookingModificationConflictError(
        "BOOKING_EARLY_CHECK_OUT_DATE_INVALID",
        "Early check-out is not allowed before the arrival date.",
      );
    }
    const sameDay = businessDate === arrivalDate;
    const newDepartureDate = sameDay ? enumerateNights(arrivalDate, 2)[1] : businessDate;
    const room = await manager.findOne(Room, { where: { id: booking.roomId } });
    if (room === null) throw new BookingRoomNotFoundError();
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
      const night = Object.freeze({ stayDate, nightlyRate: formatMinorUnits(minor) });
      if (stayDate < newDepartureDate) {
        retainedNights.push(night);
        retainedMinor += nightTax(minor, parseTaxRule(booking.taxRule)).total;
      } else {
        removedNights.push(night);
      }
    }
    const previousTotalMinor = toMinorUnits(booking.accommodationTotal, "accommodation total");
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
        newDepartureDate === previousDepartureDate ? ["status"] : ["status", "departureDate"],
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
