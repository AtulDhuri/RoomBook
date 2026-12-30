import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, Repository } from "typeorm";

import { Booking, BookingStatus } from "../bookings/booking.entity";
import { formatMinorUnits, parseExactMoney } from "../common/money/exact-money";
import { Payment } from "../payments/payment.entity";
import { PropertySettingsService } from "../property/property-settings.service";
import { GuestView } from "./guest.service";

const STATUS_LABELS: Record<BookingStatus, string> = {
  confirmed: "Confirmed",
  checked_in: "Checked in",
  checked_out: "Checked out",
  cancelled: "Cancelled",
  no_show: "No show",
};

export interface GuestBookingSummary {
  readonly id: string;
  readonly bookingReference: string;
  readonly roomNumber: string;
  readonly arrivalDate: string;
  readonly departureDate: string;
  readonly status: BookingStatus;
  readonly statusLabel: string;
  readonly total: string;
  readonly balance: string;
  readonly hasBalance: boolean;
}

export interface GuestSummaryView extends GuestView {
  readonly initials: string;
  readonly bookingCount: number;
  readonly currentStatusKind: "staying" | "arriving" | "past" | "none";
  readonly currentStatusText: string;
  readonly currentRoomNumber: string;
  readonly currentDate: string;
  readonly balance: string;
  readonly hasBalance: boolean;
  readonly totalPaid: string;
  readonly bookings: readonly GuestBookingSummary[];
}

function minor(value: unknown): number {
  return parseExactMoney(typeof value === "string" ? value : "0.00")?.minorUnits ?? 0;
}

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join("");
}

function effectiveCharge(booking: Booking): number {
  return booking.status === "cancelled" || booking.status === "no_show"
    ? minor(booking.assessedCancellationCharge)
    : minor(booking.accommodationTotal);
}

/** Read-only guest stay/payment summaries used by the Guests UI. */
@Injectable()
export class GuestSummaryService {
  constructor(
    @InjectRepository(Booking)
    private readonly bookingRows: Repository<Booking>,
    @InjectRepository(Payment)
    private readonly paymentRows: Repository<Payment>,
    private readonly settings: PropertySettingsService,
  ) {}

  async list(guests: readonly GuestView[]): Promise<GuestSummaryView[]> {
    if (guests.length === 0) {
      return [];
    }
    const today = await this.settings.getBusinessDate();
    const bookings = await this.bookingRows.find({
      where: { guestId: In(guests.map((guest) => guest.id)) },
      relations: { room: true },
      order: { arrivalDate: "DESC", bookingReference: "DESC" },
    });
    const ids = bookings.map((booking) => booking.id);
    const payments = ids.length
      ? await this.paymentRows.find({ where: { bookingId: In(ids) } })
      : [];
    const paid = new Map<string, number>();
    for (const payment of payments) {
      paid.set(payment.bookingId, (paid.get(payment.bookingId) ?? 0) + minor(payment.amount));
    }

    return guests.map((guest) => {
      const mine = bookings.filter((booking) => booking.guestId === guest.id);
      return this.build(guest, mine, paid, today);
    });
  }

  async get(guest: GuestView): Promise<GuestSummaryView> {
    return (await this.list([guest]))[0];
  }

  private build(
    guest: GuestView,
    bookings: readonly Booking[],
    paid: ReadonlyMap<string, number>,
    today: string,
  ): GuestSummaryView {
    const staying = bookings.find((booking) => booking.status === "checked_in");
    const arriving = [...bookings]
      .filter(
        (booking) =>
          booking.status === "confirmed" && booking.departureDate > today,
      )
      .sort((left, right) => left.arrivalDate.localeCompare(right.arrivalDate))[0];
    const last = bookings.find((booking) => booking.status === "checked_out");
    const statusBooking = staying ?? arriving ?? last;
    const kind = staying ? "staying" : arriving ? "arriving" : last ? "past" : "none";
    const room = statusBooking?.room?.roomNumber ?? "";
    const currentStatusText = staying
      ? `Staying · Room ${room}`
      : arriving
        ? `Arriving ${arriving.arrivalDate} · Room ${room}`
        : last
          ? `Last stay ${last.arrivalDate}`
          : "No stays yet";

    let totalPaid = 0;
    let balance = 0;
    const history = bookings.map((booking) => {
      const received = paid.get(booking.id) ?? 0;
      const due = Math.max(effectiveCharge(booking) - received, 0);
      totalPaid += received;
      balance += due;
      return {
        id: booking.id,
        bookingReference: booking.bookingReference,
        roomNumber: booking.room?.roomNumber ?? "-",
        arrivalDate: booking.arrivalDate,
        departureDate: booking.departureDate,
        status: booking.status,
        statusLabel: STATUS_LABELS[booking.status],
        total: formatMinorUnits(effectiveCharge(booking)),
        balance: formatMinorUnits(due),
        hasBalance: due > 0,
      };
    });

    return {
      ...guest,
      initials: initials(guest.fullName),
      bookingCount: bookings.filter((booking) => booking.status !== "cancelled").length,
      currentStatusKind: kind,
      currentStatusText,
      currentRoomNumber: room,
      currentDate:
        kind === "arriving"
          ? arriving!.arrivalDate
          : kind === "past"
            ? last!.arrivalDate
            : "",
      balance: formatMinorUnits(balance),
      hasBalance: balance > 0,
      totalPaid: formatMinorUnits(totalPaid),
      bookings: history,
    };
  }
}
