import { Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, Repository } from "typeorm";
import { BookingNightlyRate } from "../bookings/booking-nightly-rate.entity";
import { Booking } from "../bookings/booking.entity";
import { Payment } from "../payments/payment.entity";
import { PropertySettingsService } from "../property/property-settings.service";
import { buildBill } from "./bill-model";
import { IssuedInvoice } from "./invoice.entity";
import { InvoiceService } from "./invoice.service";

export interface BillViewInput {
  bookingId: string;
  single: boolean;
}

@Injectable()
export class BillViewService {
  constructor(
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    @InjectRepository(BookingNightlyRate) private readonly nightlyRates: Repository<BookingNightlyRate>,
    @InjectRepository(Payment) private readonly payments: Repository<Payment>,
    private readonly settings: PropertySettingsService,
    private readonly invoices: InvoiceService,
  ) {}

  async build(input: BillViewInput) {
    const booking = await this.bookings.findOne({
      where: { id: input.bookingId },
      relations: { guest: true, room: true },
    });
    if (booking === null) {
      throw new NotFoundException();
    }

    const issued = await this.invoices.findByBookingId(input.bookingId);
    return issued === null ? this.buildPreview(input, booking) : this.buildIssued(input.bookingId, issued);
  }

  private buildIssued(bookingId: string, issued: IssuedInvoice) {
    const taxAmount = parseFloat(issued.taxTotal);
    return {
      pageTitle: `Tax invoice ${issued.invoiceNumber}`,
      bookingId,
      billNumber: issued.invoiceNumber,
      billDate: issued.invoiceDate,
      hotel: {
        hotelName: issued.snapshot.hotel.name,
        hotelAddress: issued.snapshot.hotel.address,
        hotelPhone: issued.snapshot.hotel.phone,
        hotelEmail: issued.snapshot.hotel.email,
        hotelTaxId: issued.snapshot.hotel.gstin,
        billNote: issued.snapshot.hotel.billNote,
      },
      guest: {
        fullName: issued.snapshot.guest.name,
        phone: issued.snapshot.guest.phone,
        address: issued.snapshot.guest.address,
      },
      bill: {
        rooms: issued.snapshot.rooms.map((room) => ({
          ...room,
          nights: room.nights.map((night) => ({
            stayDate: night.stayDate,
            nightlyRate: night.amount,
          })),
        })),
        payments: issued.snapshot.payments.map((payment) => ({
          paidAt: new Date(payment.paidAt),
          method: payment.method,
          amount: payment.amount,
          reference: payment.reference,
        })),
        total: issued.grandTotal,
        tax:
          taxAmount > 0
            ? {
                name: issued.snapshot.taxName || "GST",
                included: issued.snapshot.taxIncluded,
                amount: issued.taxTotal,
                beforeTax: issued.taxableTotal,
                halves: { central: issued.cgstTotal, state: issued.sgstTotal },
              }
            : null,
        paid: issued.paidAtIssue,
        balance: issued.outstandingAtIssue,
        hasExtra: false,
        extra: "0.00",
      },
      isIssued: true as const,
      invoiceNumber: issued.invoiceNumber,
      invoiceDate: issued.invoiceDate,
      bookingReferences: issued.snapshot.rooms.map((room) => room.bookingReference).join(", "),
      sacCode: issued.snapshot.sac,
      limitations: issued.snapshot.limitations,
    };
  }

  private async buildPreview(input: BillViewInput, booking: Booking) {
    // Rooms saved in one step share the guest and the booking instant.
    const group = await this.bookings.find({
      where: { guestId: booking.guestId, bookedAt: booking.bookedAt },
      relations: { guest: true, room: true },
      order: { bookingReference: "ASC" },
    });
    const billed = input.single || group.length === 0 ? [booking] : group;
    const bookingIds = billed.map((item) => item.id);
    const [nightlyRates, payments, hotel, billDate] = await Promise.all([
      this.nightlyRates.find({
        where: { bookingId: In(bookingIds) },
        order: { stayDate: "ASC" },
      }),
      this.payments.find({
        where: { bookingId: In(bookingIds) },
        order: { paidAt: "ASC" },
      }),
      this.settings.getSettings(),
      this.settings.getBusinessDate(),
    ]);

    return {
      pageTitle: `Bill ${billed[0].bookingReference}`,
      bookingId: input.bookingId,
      billNumber: billed[0].bookingReference,
      billDate,
      hotel,
      guest: booking.guest,
      bill: buildBill(billed, nightlyRates, payments),
      isIssued: false as const,
      issueRooms: input.single ? "one" : "all",
      isGroup: group.length > 1,
      single: input.single,
      roomCount: group.length,
    };
  }
}
