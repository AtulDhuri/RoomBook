import { Inject, Injectable } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource, EntityManager } from "typeorm";

import { AuditOutcome } from "../audit/audit-event.entity";
import { AuditAction, AuditService } from "../audit/audit.service";
import { parseTaxRule, TaxRule } from "../billing/tax";
import { parseExactMoney } from "../common/money/exact-money";
import { PaymentService } from "../payments/payment.service";
import { SERVER_CLOCK, ServerClock } from "../property/server-clock";
import { Room } from "../rooms/room.entity";
import { agreedStay, inclusiveTaxRule, standardTaxRule } from "./agreed-price";
import { BookingNightlyRate } from "./booking-nightly-rate.entity";
import { BookingModificationConflictError, BookingModificationNotFoundError } from "./booking-modification.service";
import { Booking, BookingStatus } from "./booking.entity";
import {
  BookingActorContext,
  BookingValidationError,
  formatMinorUnits,
  resolveActor,
  resolveSourceIp,
} from "./booking.service";
import { InventoryLockService } from "./inventory-lock.service";
import { StayPricingService } from "./stay-pricing.service";

/** Cancelled and no-show bookings are charged by their policy instead. */
export const PRICE_ADJUSTABLE_STATUSES: readonly BookingStatus[] = ["confirmed", "checked_in", "checked_out"];

/** Whole rupees agreed for the stay, or back to the room's standard price. */
export type PriceChoice = number | "standard";

export interface PriceQuote {
  readonly nights: number;
  /** True when the booking already has an agreed total. */
  readonly agreed: boolean;
  readonly currentTotal: string;
  readonly standardTotal: string;
  readonly newTotal: string;
  readonly paid: string;
  readonly balance: string;
  readonly overpaid: string;
  readonly taxName: string;
}

interface PricePlan {
  readonly quote: PriceQuote;
  readonly nights: BookingNightlyRate[];
  /** New nightly prices in date order; null leaves the booking unchanged. */
  readonly rates: readonly string[] | null;
  readonly agreedRate: string | null;
  readonly taxRule: TaxRule | null;
}

/** Changes what one booking charges for its stay. */
@Injectable()
export class PriceAdjustmentService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly inventoryLocks: InventoryLockService,
    private readonly stayPricing: StayPricingService,
    private readonly payments: PaymentService,
    private readonly audit: AuditService,
    @Inject(SERVER_CLOCK)
    private readonly serverClock: ServerClock,
  ) {}

  /** Read-only. Without a choice it quotes the booking as it stands. */
  async quote(bookingId: string, choice: PriceChoice | null): Promise<PriceQuote> {
    const manager = this.dataSource.manager;
    return (await this.plan(manager, await this.load(manager, bookingId), choice)).quote;
  }

  async apply(bookingId: string, choice: PriceChoice, context: BookingActorContext): Promise<void> {
    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);
    const now = this.serverClock.now();
    const { roomId } = await this.load(this.dataSource.manager, bookingId);

    await this.inventoryLocks.runWithInventoryLocks([roomId], bookingId, async (manager) => {
      const booking = await this.load(manager, bookingId, true);
      const { quote, nights, rates, agreedRate, taxRule } = await this.plan(manager, booking, choice);
      if (rates === null) {
        return;
      }
      nights.forEach((night, index) => {
        night.nightlyRate = rates[index];
      });
      await manager.save(nights);

      booking.taxRule = taxRule === null ? null : JSON.stringify(taxRule);
      booking.agreedNightlyRate = agreedRate;
      booking.accommodationTotal = quote.newTotal;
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
            changedFields: ["nightlyRate"],
          },
        },
        manager,
      );
    });
  }

  private async load(manager: EntityManager, id: string, lock = false): Promise<Booking> {
    const booking = await manager.findOne(Booking, {
      where: { id },
      ...(lock ? { lock: { mode: "pessimistic_write" as const } } : {}),
    });
    if (booking === null) {
      throw new BookingModificationNotFoundError();
    }
    if (!PRICE_ADJUSTABLE_STATUSES.includes(booking.status)) {
      throw new BookingModificationConflictError(
        "BOOKING_MODIFICATION_STATUS_INVALID",
        "The price of a cancelled or no-show booking cannot be changed.",
      );
    }
    return booking;
  }

  private async plan(manager: EntityManager, booking: Booking, choice: PriceChoice | null): Promise<PricePlan> {
    const nights = await manager.find(BookingNightlyRate, {
      where: { bookingId: booking.id },
      order: { stayDate: "ASC" },
    });
    const rule = parseTaxRule(booking.taxRule);
    const agreed = booking.agreedNightlyRate !== null;
    const currentTotal = formatMinorUnits(parseExactMoney(String(booking.accommodationTotal))!.minorUnits);

    // Without an agreed total the booking already has its standard price.
    let standardTotal = currentTotal;
    let standardRates: string[] | null = null;
    if (agreed) {
      const room = await manager.findOneOrFail(Room, { where: { id: booking.roomId } });
      const priced = await this.stayPricing.priceStay(
        manager,
        room,
        booking.arrivalDate,
        booking.departureDate,
        nights.length,
        standardTaxRule(rule),
      );
      standardTotal = priced.accommodationTotal;
      standardRates = priced.nights.map((night) => night.nightlyRate);
    }

    let newTotal = currentTotal;
    let rates: readonly string[] | null = null;
    let agreedRate: string | null = null;
    let taxRule = rule;
    if (typeof choice === "number") {
      const stay = agreedStay(choice, nights.length);
      if (stay === null) {
        throw new BookingValidationError([
          { field: "agreedTotal", rule: "Enter a total between ₹1 and ₹1,00,000 for each night." },
        ]);
      }
      newTotal = stay.total;
      rates = stay.nights;
      agreedRate = stay.nightlyRate;
      taxRule = inclusiveTaxRule(rule);
    } else if (choice === "standard" && standardRates !== null) {
      newTotal = standardTotal;
      rates = standardRates;
      taxRule = standardTaxRule(rule);
    }

    const balance = await this.payments.projectBalanceWithin(manager, {
      id: booking.id,
      currencyCode: booking.currencyCode,
      status: booking.status,
      accommodationTotal: newTotal,
      assessedCancellationCharge: booking.assessedCancellationCharge,
    });

    return {
      nights,
      rates,
      agreedRate,
      taxRule,
      quote: {
        nights: nights.length,
        agreed,
        currentTotal,
        standardTotal,
        newTotal,
        paid: balance.paymentTotal,
        balance: balance.outstandingBalance,
        overpaid: balance.overpaymentAmount,
        taxName: rule === null || rule.mode === "none" ? "" : rule.name,
      },
    };
  }
}
