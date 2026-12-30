import { Body, Controller, Get, Param, Post, Render, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";

import { CsrfProtected } from "../auth/csrf.guard";
import { CsrfService } from "../auth/csrf.service";
import { layoutForRequest } from "../auth/layout-view";
import { Roles } from "../auth/permissions";
import { PropertySettingsService } from "../property/property-settings.service";
import { StaffRole } from "../staff/staff-account.entity";
import { getBooking, redirectToBooking, stayActorContext } from "./booking-controller.support";
import { BOOKING_BASE_PATH, BOOKING_ROUTE, BOOKING_VIEWS } from "./booking-http.constants";
import { CheckOutPageModel } from "./booking-page.models";
import { BookingQueryService } from "./booking-query.service";
import { parseCheckInAction, parseCheckOutAction, parseStayBookingId } from "./stay.dto";
import { StayService } from "./stay.service";

@Controller(BOOKING_ROUTE)
export class BookingStayController {
  constructor(
    private readonly stay: StayService,
    private readonly queries: BookingQueryService,
    private readonly settings: PropertySettingsService,
    private readonly csrf: CsrfService,
  ) {}

  @Post("/:id/check-in")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async checkIn(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const bookingId = parseStayBookingId(rawId);
    parseCheckInAction(body);
    const booking = await this.stay.checkIn(bookingId, stayActorContext(request));
    redirectToBooking(response, booking.id);
  }

  @Get("/:id/check-out")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.checkOut)
  async checkOutForm(@Param("id") rawId: string, @Req() request: Request): Promise<CheckOutPageModel> {
    const bookingId = parseStayBookingId(rawId);
    const booking = await getBooking(this.queries, bookingId);
    return {
      ...layoutForRequest(request, `${BOOKING_BASE_PATH}/${booking.id}`, this.csrf),
      pageTitle: "Check out",
      formAction: `${BOOKING_BASE_PATH}/${booking.id}/check-out`,
      booking,
      overdue:
        booking.status === "checked_in" && (await this.settings.getBusinessDate()) > String(booking.departureDate),
    };
  }

  @Post("/:id/check-out")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async checkOut(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const bookingId = parseStayBookingId(rawId);
    parseCheckOutAction(body);
    const booking = await this.stay.checkOut(bookingId, stayActorContext(request));
    redirectToBooking(response, booking.id);
  }
}
