import { Controller, Get, Param, Query, Render, Req } from "@nestjs/common";
import type { Request } from "express";
import { CsrfService } from "../auth/csrf.service";
import { Roles } from "../auth/permissions";
import { getRequestSession } from "../auth/session.middleware";
import { parseBookingId } from "../bookings/booking.dto";
import { StaffRole } from "../staff/staff-account.entity";
import { billingLayout } from "./billing-layout";
import { BillViewService } from "./bill-view.service";

@Controller()
export class BillController {
  constructor(
    private readonly billViews: BillViewService,
    private readonly csrf: CsrfService,
  ) {}

  /** Rooms booked together share one bill unless `rooms=one` is asked for. */
  @Get("bookings/:id/bill")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render("bookings/bill")
  async bill(@Param("id") rawId: string, @Req() request: Request, @Query("rooms") roomsQuery?: unknown) {
    const bookingId = parseBookingId(rawId);
    const session = getRequestSession(request);
    return {
      ...billingLayout(session, `/bookings/${bookingId}/bill`, session ? this.csrf.createToken(session) : ""),
      ...(await this.billViews.build({ bookingId, single: roomsQuery === "one" })),
      isAdmin: getRequestSession(request)?.account?.role === StaffRole.Admin,
    };
  }
}
