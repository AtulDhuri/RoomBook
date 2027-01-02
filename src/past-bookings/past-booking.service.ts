/*
 * Records a stay that began before today, together with the guest and the
 * money already received. Everything is saved in one transaction:
 * guests, bookings, booking_nightly_rates, payments and audit_events.
 */
import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { EntityManager } from "typeorm";
import { AuditOutcome } from "../audit/audit-event.entity";
import { AuditAction, AuditService } from "../audit/audit.service";
import { InvoiceService } from "../billing/invoice.service";
import { parseTaxRule } from "../billing/tax";
import { agreedStay, inclusiveTaxRule } from "../bookings/agreed-price";
import { AvailabilityService } from "../bookings/availability.service";
import { BookingNightlyRate } from "../bookings/booking-nightly-rate.entity";
import { BookingReferenceService } from "../bookings/booking-reference.service";
import { BookingRequestValidationError } from "../bookings/booking.dto";
import { Booking } from "../bookings/booking.entity";
import { BookingActorContext } from "../bookings/booking.service";
import { InventoryLockService } from "../bookings/inventory-lock.service";
import { StayPricingService } from "../bookings/stay-pricing.service";
import { CancellationPolicy } from "../cancellation-policies/cancellation-policy.entity";
import { daysBetween } from "../common/dates/stay-dates";
import { Guest } from "../guests/guest.entity";
import { GuestService } from "../guests/guest.service";
import { Payment } from "../payments/payment.entity";
import { PropertySettingsService } from "../property/property-settings.service";
import { SERVER_CLOCK, ServerClock } from "../property/server-clock";
import { Room } from "../rooms/room.entity";
import { PastBookingDto } from "./past-booking.dto";

/** Start of the financial year in which the hotel began using the application. */
const EARLIEST_PAST_DATE = "2026-04-01";

/** A time on a hotel-local (IST) date, never later than now. */
function istInstant(date: string, time: string, now: Date): Date {
  const instant = new Date(`${date}T${time}:00+05:30`);
  return instant.getTime() > now.getTime() ? new Date(now.getTime()) : instant;
}

function invalid(field: string, rule: string): BookingRequestValidationError {
  return new BookingRequestValidationError([{ field, rule }]);
}

function checkDates(dto: PastBookingDto, today: string): number {
  const { arrivalDate, departureDate, stayStatus } = dto;
  if (arrivalDate < EARLIEST_PAST_DATE) {
    throw invalid("arrivalDate", "Check-in cannot be before 1 April 2026.");
  }
  if (arrivalDate >= today) {
    throw invalid("arrivalDate", "Check-in must be before today. Use a normal booking for today or later.");
  }
  const nights = daysBetween(arrivalDate, departureDate);
  if (nights < 1 || nights > 366) {
    throw invalid("departureDate", "Check-out must be after check-in, and within one year.");
  }
  if (stayStatus === "completed" && departureDate > today) {
    throw invalid("departureDate", "A completed stay cannot end after today.");
  }
  if (stayStatus === "staying" && departureDate < today) {
    throw invalid("departureDate", "For a guest still staying, check-out must be today or later.");
  }
  for (const payment of dto.payments) {
    if (payment.date < EARLIEST_PAST_DATE || payment.date > today) {
      throw invalid(`paymentDate${payment.row}`, "Choose a date from 1 April 2026 to today.");
    }
  }
  const paid = dto.payments.reduce((sum, payment) => sum + payment.amountMinorUnits, 0);
  if (paid > dto.totalAmount * 100) {
    throw invalid("totalAmount", "The payments add up to more than the amount charged.");
  }
  return nights;
}

@Injectable()
export class PastBookingService {
  constructor(
    private readonly inventoryLocks: InventoryLockService,
    private readonly availability: AvailabilityService,
    private readonly references: BookingReferenceService,
    private readonly pricing: StayPricingService,
    private readonly settings: PropertySettingsService,
    private readonly guests: GuestService,
    private readonly audit: AuditService,
    private readonly invoices: InvoiceService,
    @Inject(SERVER_CLOCK) private readonly clock: ServerClock,
  ) {}

  async create(dto: PastBookingDto, actor: BookingActorContext): Promise<Booking> {
    const now = this.clock.now();
    const today = await this.settings.getBusinessDate();
    const currencyCode = await this.settings.getCurrencyCode();
    const nights = checkDates(dto, today);
    const agreed = agreedStay(dto.totalAmount, nights);
    if (agreed === null) {
      throw invalid("totalAmount", "Enter a total between ₹1 and ₹1,00,000 for each night.");
    }
    const staffId = actor.actorStaffAccountId as string;
    const auditBase = {
      outcome: AuditOutcome.Success,
      sourceIp: actor.sourceIp ?? "unknown",
      actorStaffAccountId: staffId,
      actorLoginIdentifier: actor.actorLoginIdentifier ?? null,
      occurredAt: now,
    };

    return this.inventoryLocks.runWithInventoryLocks([dto.roomId], null, async (manager) => {
      const room = await manager.findOne(Room, { where: { id: dto.roomId } });
      if (room === null || room.isActive !== true) {
        throw invalid("roomId", "Choose an active room.");
      }
      if (dto.adultCount + dto.childCount > room.capacity) {
        throw invalid("childCount", "This room cannot take that many people.");
      }
      await this.requireFreeRoom(manager, dto);
      const policy = await manager.findOne(CancellationPolicy, { where: { isDefault: true, isActive: true } });
      if (policy === null) {
        throw new ConflictException("Set a default cancellation policy first.");
      }
      const guestId = await this.findOrCreateGuest(manager, dto, actor);

      const tax = parseTaxRule((await this.settings.getSettings(manager)).taxRule);
      const taxRule = inclusiveTaxRule(tax === null || tax.mode === "none" ? null : tax);
      const priced = await this.pricing.priceStay(manager, room, dto.arrivalDate, dto.departureDate, nights, taxRule);
      const completed = dto.stayStatus === "completed";

      const booking = new Booking();
      Object.assign(booking, {
        id: randomUUID(),
        guestId,
        roomId: room.id,
        arrivalDate: dto.arrivalDate,
        departureDate: dto.departureDate,
        adultCount: dto.adultCount,
        childCount: dto.childCount,
        status: completed ? "checked_out" : "checked_in",
        currencyCode,
        accommodationTotal: agreed.total,
        taxRule: taxRule === null ? null : JSON.stringify(taxRule),
        agreedNightlyRate: agreed.nightlyRate,
        cancellationPolicyId: policy.id,
        cancellationPolicyName: policy.name,
        cancellationCutoffDays: policy.cutoffDays,
        cancellationChargeType: policy.lateChargeType,
        cancellationChargeValue: policy.lateChargeValue,
        assessedCancellationCharge: null,
        // The entry time, which also keeps this booking on its own bill.
        bookedAt: now,
        checkedInAt: istInstant(dto.arrivalDate, "12:00", now),
        checkedOutAt: completed ? istInstant(dto.departureDate, "11:00", now) : null,
        cancelledAt: null,
        noShowAt: null,
        createdByStaffAccountId: staffId,
        updatedByStaffAccountId: staffId,
        createdAt: now,
        updatedAt: now,
      });
      await this.references.withUniqueReference(async (reference) => {
        booking.bookingReference = reference;
        await manager.save(booking);
        return booking;
      }, manager);
      await manager.save(
        priced.nights.map((night, index) =>
          Object.assign(new BookingNightlyRate(), {
            bookingId: booking.id,
            stayDate: night.stayDate,
            nightlyRate: agreed.nights[index],
          }),
        ),
      );
      await this.audit.record(
        {
          ...auditBase,
          action: AuditAction.BookingCreated,
          metadata: {
            bookingId: booking.id,
            bookingReference: booking.bookingReference,
            guestId,
            roomId: room.id,
            newArrivalDate: booking.arrivalDate,
            newDepartureDate: booking.departureDate,
            newBookingStatus: booking.status,
          },
        },
        manager,
      );

      for (const entry of dto.payments) {
        const payment = Object.assign(new Payment(), {
          id: randomUUID(),
          bookingId: booking.id,
          amount: entry.amount,
          currencyCode,
          method: entry.method,
          externalReference: null,
          submissionKey: randomUUID(),
          paidAt: istInstant(entry.date, "12:00", now),
          receivedByStaffAccountId: staffId,
          createdAt: now,
        });
        await manager.save(payment);
        await this.audit.record(
          {
            ...auditBase,
            action: AuditAction.PaymentRecorded,
            metadata: { bookingId: booking.id, paymentId: payment.id, changedFields: ["payment"] },
          },
          manager,
        );
      }
      if (completed) {
        // Saved with the booking, so a past stay never exists without its invoice.
        await this.invoices.issue(booking.id, true, { staffAccountId: staffId, sourceIp: auditBase.sourceIp }, manager);
      }
      return booking;
    });
  }

  /** Reuses an active guest with the same name and mobile number. */
  private async findOrCreateGuest(
    manager: EntityManager,
    dto: PastBookingDto,
    actor: BookingActorContext,
  ): Promise<string> {
    const name = (value: string): string => value.trim().replace(/\s+/g, " ").toLowerCase();
    const phone = (value: string | null): string => (value ?? "").replace(/\D/g, "").slice(-10);
    const existing = (await manager.find(Guest, { where: { isActive: true } })).find(
      (guest) => name(guest.fullName) === name(dto.guestName) && phone(guest.phone) === phone(dto.guestPhone),
    );
    if (existing !== undefined) {
      return existing.id;
    }
    const created = await this.guests.createGuest(
      {
        fullName: dto.guestName,
        phone: dto.guestPhone,
        ...(dto.guestEmail ? { email: dto.guestEmail } : {}),
        ...(dto.guestAddress ? { address: dto.guestAddress } : {}),
        ...(dto.identityReference ? { identityReference: dto.identityReference } : {}),
      },
      {
        actorStaffAccountId: actor.actorStaffAccountId ?? null,
        actorLoginIdentifier: actor.actorLoginIdentifier ?? null,
        sourceIp: actor.sourceIp ?? "unknown",
      },
      manager,
    );
    return created.id;
  }

  /** Completed stays count too, so the same past stay cannot be entered twice. */
  private async requireFreeRoom(manager: EntityManager, dto: PastBookingDto): Promise<void> {
    const current = await this.availability.findOverlappingBookingsForUpdate(
      dto.roomId,
      dto.arrivalDate,
      dto.departureDate,
      { manager },
    );
    const finished = await manager
      .createQueryBuilder(Booking, "booking")
      .where("booking.roomId = :roomId AND booking.status = 'checked_out'", { roomId: dto.roomId })
      .andWhere("booking.arrivalDate < :to AND booking.departureDate > :from", {
        from: dto.arrivalDate,
        to: dto.departureDate,
      })
      .getMany();
    const clash = current[0] ?? finished[0];
    if (clash !== undefined) {
      throw new ConflictException(
        `This room already has booking ${clash.bookingReference} for some of these dates. Nothing was saved.`,
      );
    }
  }
}
