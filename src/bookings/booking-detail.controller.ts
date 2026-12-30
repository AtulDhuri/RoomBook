import { Controller, Get, Param, Query, Render, Req } from "@nestjs/common";
import type { Request } from "express";

import { CsrfService } from "../auth/csrf.service";
import { layoutForRequest } from "../auth/layout-view";
import { Roles } from "../auth/permissions";
import { getRequestSession } from "../auth/session.middleware";
import { formatMinorUnits, parseExactMoney } from "../common/money/exact-money";
import { PaymentService } from "../payments/payment.service";
import { PropertySettingsService } from "../property/property-settings.service";
import { StaffRole } from "../staff/staff-account.entity";
import { getBooking, includedTax } from "./booking-controller.support";
import { parseBookingId } from "./booking.dto";
import { BOOKING_BASE_PATH, BOOKING_ROUTE, BOOKING_VIEWS } from "./booking-http.constants";
import { BookingDetailPageModel } from "./booking-page.models";
import { BookingQueryService } from "./booking-query.service";
import { FoodNoteService } from "./food-note.service";
import { PRICE_ADJUSTABLE_STATUSES } from "./price-adjustment.service";

@Controller(BOOKING_ROUTE)
export class BookingDetailController {
  constructor(
    private readonly queries: BookingQueryService,
    private readonly payments: PaymentService,
    private readonly foodNoteService: FoodNoteService,
    private readonly settings: PropertySettingsService,
    private readonly csrf: CsrfService,
  ) {}

  @Get("/created")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render("bookings/created")
  async created(@Query("ids") ids: unknown, @Req() request: Request) {
    const bookingIds = String(ids ?? "")
      .split(",")
      .slice(0, 10)
      .map(parseBookingId);
    const bookings = await Promise.all(bookingIds.map((id) => getBooking(this.queries, id)));
    const total = bookings.reduce(
      (sum, booking) => sum + (parseExactMoney(booking.accommodationTotal)?.minorUnits ?? 0),
      0,
    );
    return {
      ...layoutForRequest(request, `${BOOKING_BASE_PATH}/created`, this.csrf),
      pageTitle: "Rooms booked",
      bookings,
      total: formatMinorUnits(total),
    };
  }

  @Get("/:id")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.detail)
  async detail(@Param("id") rawId: string, @Req() request: Request): Promise<BookingDetailPageModel> {
    const bookingId = parseBookingId(rawId);
    const booking = await getBooking(this.queries, bookingId);
    const balance = await this.payments.balanceFor(booking.id);
    const paymentHistory = await this.payments.history(booking.id);
    const foodNotes = await this.foodNoteService.list(booking.id);
    return {
      ...layoutForRequest(request, `${BOOKING_BASE_PATH}/${booking.id}`, this.csrf),
      pageTitle: "Booking details",
      booking,
      canAdjustPrice:
        getRequestSession(request)?.account?.role === StaffRole.Admin &&
        PRICE_ADJUSTABLE_STATUSES.includes(booking.status),
      canMarkNoShow:
        booking.status === "confirmed" && (await this.settings.getBusinessDate()) >= String(booking.arrivalDate),
      tax: includedTax(booking),
      balance,
      payments: paymentHistory,
      foodNotes,
      hasOutstandingBalance: balance.outstandingBalance !== "0.00",
      hasOverpayment: balance.overpaymentAmount !== "0.00",
    };
  }
}
