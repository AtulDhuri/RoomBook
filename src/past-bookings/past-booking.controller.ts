import { Body, Controller, Get, Post, Render, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { CsrfProtected } from "../auth/csrf.guard";
import { CsrfService } from "../auth/csrf.service";
import { layoutForRequest } from "../auth/layout-view";
import { Roles } from "../auth/permissions";
import { actorContextForRequest } from "../auth/request-context";
import { BookingQueryService } from "../bookings/booking-query.service";
import { PAYMENT_METHODS } from "../payments/payment.entity";
import { StaffRole } from "../staff/staff-account.entity";
import { PAST_PAYMENT_ROWS, parsePastBookingDto } from "./past-booking.dto";
import { PastBookingService } from "./past-booking.service";

const METHOD_LABELS: Record<(typeof PAYMENT_METHODS)[number], string> = {
  cash: "Cash",
  upi: "UPI",
  card_recorded: "Card",
  bank_transfer: "Bank transfer",
  other: "Other",
};

/** Administrator-only entry of stays that began before today. */
@Controller("past-bookings")
export class PastBookingController {
  constructor(
    private readonly pastBookings: PastBookingService,
    private readonly queries: BookingQueryService,
    private readonly csrf: CsrfService,
  ) {}

  @Get()
  @Roles(StaffRole.Admin)
  @Render("past-bookings/new")
  async form(@Req() request: Request) {
    const rooms = await this.queries.getActiveRooms();
    return {
      ...layoutForRequest(request, "/past-bookings", this.csrf),
      pageTitle: "Add past booking",
      rooms,
      paymentRows: Array.from({ length: PAST_PAYMENT_ROWS }, (_, index) => index + 1),
      methods: PAYMENT_METHODS.map((value) => ({ value, label: METHOD_LABELS[value] })),
    };
  }

  @Post()
  @Roles(StaffRole.Admin)
  @CsrfProtected()
  async create(@Body() body: unknown, @Req() request: Request, @Res() response: Response): Promise<void> {
    const booking = await this.pastBookings.create(parsePastBookingDto(body), actorContextForRequest(request));
    response.redirect(303, `/bookings/${booking.id}`);
  }
}
