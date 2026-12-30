import { Injectable } from "@nestjs/common";

import { paginate, PaginationViewModel, parsePagination, withoutPagination } from "../common/pagination";
import { PaymentService } from "../payments/payment.service";
import { PropertySettingsService } from "../property/property-settings.service";
import { BookingListQueryDto, parseBookingListQuery } from "./booking.dto";
import { BookingListFilters, BookingQueryService } from "./booking-query.service";
import { Booking, BookingStatus } from "./booking.entity";

const BOOKING_BASE_PATH = "/bookings";

export const BOOKING_STATUS_OPTIONS = Object.freeze([
  Object.freeze({ value: "confirmed", label: "Confirmed" }),
  Object.freeze({ value: "checked_in", label: "Checked in" }),
  Object.freeze({ value: "checked_out", label: "Checked out" }),
  Object.freeze({ value: "cancelled", label: "Cancelled" }),
  Object.freeze({ value: "no_show", label: "No show" }),
] as const);

export interface BookingListItem {
  readonly id: string;
  readonly bookingReference: string;
  readonly guestName: string;
  readonly guestPhone: string;
  readonly roomNumber: string;
  readonly arrivalDate: string;
  readonly departureDate: string;
  readonly status: BookingStatus;
  readonly statusLabel: string;
  readonly total: string;
  readonly paid: string;
  readonly balance: string;
  readonly overpayment: string;
  readonly hasBalance: boolean;
  readonly hasOverpayment: boolean;
  readonly canCheckIn: boolean;
  readonly canCheckOut: boolean;
}

export interface BookingListViewModel {
  readonly pageTitle: string;
  readonly bookings: readonly BookingListItem[];
  readonly filters: BookingListQueryDto;
  readonly filterOptions: readonly { value: string; label: string; count: number; active: boolean }[];
  readonly resultCount: number;
  readonly pagination: PaginationViewModel;
  readonly isFiltered: boolean;
}

@Injectable()
export class BookingListViewService {
  constructor(
    private readonly queries: BookingQueryService,
    private readonly payments: PaymentService,
    private readonly settings: PropertySettingsService,
  ) {}

  async build(query: Readonly<Record<string, unknown>>): Promise<BookingListViewModel> {
    const rawQuery = query ?? {};
    const paginationRequest = parsePagination(rawQuery);
    const filters = parseBookingListQuery(withoutPagination(rawQuery, "page"));
    const businessDate = await this.settings.getBusinessDate();
    const [selectedBookings, countRows] = await Promise.all([
      this.listBookings(filters, businessDate),
      this.listBookings({ ...filters, filter: "all" }, businessDate),
    ]);
    const page = paginate(selectedBookings, paginationRequest, {
      basePath: BOOKING_BASE_PATH,
      query: { ...filters },
      label: "Bookings pagination",
    });
    const balances = page.items.length
      ? await this.payments.projectBalances(page.items.map((booking) => booking.id))
      : [];
    const balanceById = new Map(balances.map((balance) => [balance.bookingId, balance]));
    const labels = new Map(BOOKING_STATUS_OPTIONS.map((option) => [option.value, option.label]));
    const items: BookingListItem[] = page.items.map((booking) => {
      const balance = balanceById.get(booking.id)!;
      return {
        id: booking.id,
        bookingReference: booking.bookingReference,
        guestName: booking.guest?.fullName ?? "Not available",
        guestPhone: booking.guest?.phone ?? "",
        roomNumber: booking.room?.roomNumber ?? "-",
        arrivalDate: booking.arrivalDate,
        departureDate: booking.departureDate,
        status: booking.status,
        statusLabel: labels.get(booking.status) ?? booking.status,
        total: balance.effectiveCharge,
        paid: balance.paymentTotal,
        balance: balance.outstandingBalance,
        overpayment: balance.overpaymentAmount,
        hasBalance: balance.outstandingBalance !== "0.00",
        hasOverpayment: balance.overpaymentAmount !== "0.00",
        canCheckIn:
          booking.status === "confirmed" && booking.arrivalDate <= businessDate && booking.departureDate > businessDate,
        canCheckOut: booking.status === "checked_in" && booking.departureDate === businessDate,
      };
    });
    const options = [
      ["all", "All"],
      ["arriving_today", "Arriving Today"],
      ["departing_today", "Leaving Today"],
      ["staying", "Staying Now"],
      ["upcoming", "Upcoming"],
      ["checked_out", "Checked Out"],
      ["cancelled", "Cancelled"],
      ["no_show", "No Show"],
    ] as const;
    const matches = (booking: Booking, key: string): boolean => {
      switch (key) {
        case "arriving_today":
          return booking.arrivalDate === businessDate && !["cancelled", "no_show"].includes(booking.status);
        case "departing_today":
          return (
            (booking.departureDate === businessDate && ["checked_in", "checked_out"].includes(booking.status)) ||
            (booking.departureDate < businessDate && booking.status === "checked_in")
          );
        case "staying":
          return booking.status === "checked_in";
        case "upcoming":
          return booking.status === "confirmed" && booking.departureDate > businessDate;
        case "checked_out":
          return booking.status === "checked_out";
        case "cancelled":
          return booking.status === "cancelled";
        case "no_show":
          return booking.status === "no_show";
        default:
          return true;
      }
    };
    const selected = filters.filter ?? "all";

    return {
      pageTitle: "Bookings",
      bookings: items,
      filters,
      filterOptions: options.map(([value, label]) => ({
        value,
        label,
        count: countRows.filter((booking) => matches(booking, value)).length,
        active: value === selected,
      })),
      resultCount: page.pagination.totalItems,
      pagination: page.pagination,
      isFiltered: Boolean(
        filters.q ||
        filters.from ||
        filters.to ||
        (filters.filter && filters.filter !== "all") ||
        filters.arrivalDate ||
        filters.status ||
        filters.reference,
      ),
    };
  }

  private async listBookings(
    filters: BookingListFilters,
    businessDate?: string,
  ): Promise<Awaited<ReturnType<BookingQueryService["listBookings"]>>> {
    if (typeof this.queries.listBookings === "function") {
      return this.queries.listBookings(filters, businessDate);
    }

    return this.queries.list(filters);
  }
}
