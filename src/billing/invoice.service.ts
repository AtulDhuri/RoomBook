import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { randomUUID } from "node:crypto";
import { DataSource, EntityManager, In } from "typeorm";
import { AuditOutcome } from "../audit/audit-event.entity";
import { AuditAction, AuditService } from "../audit/audit.service";
import { BookingNightlyRate } from "../bookings/booking-nightly-rate.entity";
import { Booking } from "../bookings/booking.entity";
import { formatMinorUnits, parseExactMoney } from "../common/money/exact-money";
import { Payment } from "../payments/payment.entity";
import { isCompletedPastEntry } from "../past-bookings/past-entry";
import { PropertySettingsService } from "../property/property-settings.service";
import { SERVER_CLOCK, ServerClock } from "../property/server-clock";
import { buildBill, METHOD_LABELS } from "./bill-model";
import { InvoiceBooking } from "./invoice-booking.entity";
import { InvoiceFyCounter } from "./invoice-counter.entity";
import { financialYearForDate, formatInvoiceNumber } from "./invoice-number";
import { IssuedInvoice, IssuedInvoiceSnapshot, InvoiceNightSnapshot } from "./invoice.entity";
import { nightTax, parseTaxRule } from "./tax";

export interface InvoiceActorContext {
  staffAccountId: string;
  sourceIp: string;
}

function minor(value: string): number {
  const parsed = parseExactMoney(value);
  if (parsed === null) throw new ConflictException("Stored billing data is invalid; the invoice was not issued.");
  return parsed.minorUnits;
}

@Injectable()
export class InvoiceService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly settings: PropertySettingsService,
    private readonly audit: AuditService,
    @Inject(SERVER_CLOCK) private readonly clock: ServerClock,
  ) {}

  async findByBookingId(bookingId: string): Promise<IssuedInvoice | null> {
    const link = await this.dataSource.getRepository(InvoiceBooking).findOne({ where: { bookingId } });
    return link === null
      ? null
      : this.dataSource.getRepository(IssuedInvoice).findOne({ where: { id: link.invoiceId } });
  }

  /** Pass manager to issue inside the caller's own transaction. */
  async issue(
    bookingId: string,
    single: boolean,
    actor: InvoiceActorContext,
    transaction?: EntityManager,
  ): Promise<IssuedInvoice> {
    const work = async (manager: EntityManager): Promise<IssuedInvoice> => {
      const requested = await manager
        .getRepository(Booking)
        .createQueryBuilder("booking")
        .setLock("pessimistic_write")
        .leftJoinAndSelect("booking.guest", "guest")
        .leftJoinAndSelect("booking.room", "room")
        .where("booking.id = :id", { id: bookingId })
        .getOne();
      if (requested === null) throw new NotFoundException();

      const group = single
        ? [requested]
        : await manager
            .getRepository(Booking)
            .createQueryBuilder("booking")
            .setLock("pessimistic_write")
            .leftJoinAndSelect("booking.guest", "guest")
            .leftJoinAndSelect("booking.room", "room")
            .where("booking.guestId = :guestId AND booking.bookedAt = :bookedAt", {
              guestId: requested.guestId,
              bookedAt: requested.bookedAt,
            })
            .orderBy("booking.bookingReference", "ASC")
            .getMany();
      const bookings = group.length === 0 ? [requested] : group;
      const ids = bookings.map((item) => item.id);
      const existingLinks = await manager.find(InvoiceBooking, { where: { bookingId: In(ids) } });
      if (existingLinks.length > 0) {
        const invoiceIds = new Set(existingLinks.map((link) => link.invoiceId));
        if (invoiceIds.size !== 1 || existingLinks.length !== ids.length)
          throw new ConflictException("Part of this booking group already has an official invoice.");
        const existing = await manager.findOneByOrFail(IssuedInvoice, { id: existingLinks[0].invoiceId });
        return existing;
      }

      const [rates, payments, hotel, today] = await Promise.all([
        manager.find(BookingNightlyRate, { where: { bookingId: In(ids) }, order: { stayDate: "ASC" } }),
        manager.find(Payment, { where: { bookingId: In(ids) }, order: { paidAt: "ASC", id: "ASC" } }),
        this.settings.getSettings(manager),
        this.settings.getBusinessDate(manager),
      ]);
      const bill = buildBill(bookings, rates, payments);
      // A past stay entered afterwards is invoiced on the day the guest left.
      const invoiceDate = isCompletedPastEntry(requested) ? String(requested.departureDate) : today;
      const fy = financialYearForDate(invoiceDate);
      const sequence = await this.nextSequence(manager, fy);
      const invoice = new IssuedInvoice();
      invoice.id = randomUUID();
      invoice.invoiceNumber = formatInvoiceNumber(fy, sequence);
      invoice.financialYear = fy;
      invoice.sequenceNumber = sequence;
      invoice.invoiceDate = invoiceDate;
      invoice.status = "issued";
      invoice.issuedAt = new Date(this.clock.now().getTime());
      invoice.currencyCode = hotel.currencyCode;
      invoice.grandTotal = bill.total;
      invoice.taxTotal = bill.tax?.amount ?? "0.00";
      invoice.taxableTotal = bill.tax?.beforeTax ?? bill.total;
      const taxMinor = minor(invoice.taxTotal);
      invoice.cgstTotal = formatMinorUnits(Math.floor(taxMinor / 2));
      invoice.sgstTotal = formatMinorUnits(taxMinor - Math.floor(taxMinor / 2));
      invoice.igstTotal = "0.00";
      invoice.paidAtIssue = bill.paid;
      invoice.outstandingAtIssue = bill.balance;
      invoice.issuedByStaffAccountId = actor.staffAccountId;
      invoice.snapshot = this.snapshot(bookings, rates, payments, hotel, bill);
      await manager.save(invoice);
      await manager.save(
        bookings.map((booking) =>
          Object.assign(new InvoiceBooking(), {
            invoiceId: invoice.id,
            bookingId: booking.id,
            bookingReference: booking.bookingReference,
          }),
        ),
      );
      await this.audit.record(
        {
          action: AuditAction.InvoiceIssued,
          outcome: AuditOutcome.Success,
          sourceIp: actor.sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          occurredAt: invoice.issuedAt,
          metadata: {
            invoiceId: invoice.id,
            invoiceNumber: invoice.invoiceNumber,
            bookingId: requested.id,
            bookingReference: requested.bookingReference,
          },
        },
        manager,
      );
      return invoice;
    };
    return transaction === undefined ? this.dataSource.transaction(work) : work(transaction);
  }

  private async nextSequence(manager: EntityManager, fy: string): Promise<number> {
    await manager.query(
      "INSERT INTO `invoice_fy_counters` (`financial_year`,`last_sequence`,`updated_at`) VALUES (?,0,?) " +
        "ON DUPLICATE KEY UPDATE `financial_year`=`financial_year`",
      [fy, this.clock.now()],
    );
    const counter = await manager
      .getRepository(InvoiceFyCounter)
      .createQueryBuilder("counter")
      .setLock("pessimistic_write")
      .where("counter.financialYear = :fy", { fy })
      .getOneOrFail();
    if (counter.lastSequence >= 999999)
      throw new ConflictException("The invoice sequence for this financial year is exhausted.");
    counter.lastSequence += 1;
    counter.updatedAt = new Date(this.clock.now().getTime());
    await manager.save(counter);
    return counter.lastSequence;
  }

  private snapshot(
    bookings: Booking[],
    rates: BookingNightlyRate[],
    payments: Payment[],
    hotel: any,
    bill: ReturnType<typeof buildBill>,
  ): IssuedInvoiceSnapshot {
    const rooms = bookings.map((booking) => {
      const closed = booking.status === "cancelled" || booking.status === "no_show";
      const rule = parseTaxRule(booking.taxRule);
      const nights: InvoiceNightSnapshot[] = closed
        ? []
        : rates
            .filter((rate) => rate.bookingId === booking.id)
            .map((rate) => {
              const result = nightTax(minor(rate.nightlyRate), rule);
              return {
                stayDate: rate.stayDate,
                amount: rate.nightlyRate,
                taxable: formatMinorUnits(result.net),
                tax: formatMinorUnits(result.tax),
                total: formatMinorUnits(result.total),
                taxRateBasisPoints: result.rate,
              };
            });
      return {
        bookingId: booking.id,
        bookingReference: booking.bookingReference,
        roomNumber: booking.room?.roomNumber ?? "-",
        roomType: booking.room?.roomType ?? "",
        arrivalDate: booking.arrivalDate,
        departureDate: booking.departureDate,
        chargeLabel:
          booking.status === "cancelled" ? "Cancellation charge" : booking.status === "no_show" ? "No-show charge" : "",
        charge: closed
          ? formatMinorUnits(minor(booking.assessedCancellationCharge ?? "0.00"))
          : booking.accommodationTotal,
        nights,
      };
    });
    const limitations = [
      "Guest GSTIN is unavailable in the source data.",
      "IGST is not modeled; tax is retained as the existing CGST/SGST split.",
      "Refunds, credit notes, and authoritative advance-payment classification are not recorded.",
    ];
    return {
      hotel: {
        name: hotel.hotelName,
        address: hotel.hotelAddress,
        phone: hotel.hotelPhone,
        email: hotel.hotelEmail,
        gstin: hotel.hotelTaxId,
        billNote: hotel.billNote,
      },
      guest: {
        name: bookings[0].guest.fullName,
        phone: bookings[0].guest.phone ?? "",
        email: bookings[0].guest.email ?? "",
        address: bookings[0].guest.address ?? "",
        gstin: "",
      },
      rooms,
      payments: payments.map((payment) => ({
        paymentId: payment.id,
        bookingId: payment.bookingId,
        paidAt: payment.paidAt.toISOString(),
        method: METHOD_LABELS[payment.method],
        amount: payment.amount,
        reference: payment.externalReference,
      })),
      taxName: bill.tax?.name ?? "",
      taxIncluded: bill.tax?.included ?? false,
      sac: hotel.accommodationSacCode,
      limitations,
    };
  }
}
