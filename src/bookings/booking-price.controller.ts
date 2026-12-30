import { Body, Controller, Get, Param, Post, Query, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";

import { CsrfProtected } from "../auth/csrf.guard";
import { Roles } from "../auth/permissions";
import { actorContextForRequest } from "../auth/request-context";
import { StaffRole } from "../staff/staff-account.entity";
import { isRecord, redirectToBooking } from "./booking-controller.support";
import { BookingRequestValidationError, parseAgreedTotal, parseBookingId } from "./booking.dto";
import { BOOKING_ROUTE } from "./booking-http.constants";
import { PriceAdjustmentService, PriceChoice, PriceQuote } from "./price-adjustment.service";

@Controller(BOOKING_ROUTE)
export class BookingPriceController {
  constructor(private readonly prices: PriceAdjustmentService) {}

  @Get("/:id/price")
  @Roles(StaffRole.Admin)
  async priceQuote(@Param("id") rawId: string, @Query("agreedTotal") total?: unknown): Promise<PriceQuote> {
    return this.prices.quote(parseBookingId(rawId), total === undefined ? null : this.priceChoice(total));
  }

  @Post("/:id/price")
  @Roles(StaffRole.Admin)
  @CsrfProtected()
  async changePrice(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const id = parseBookingId(rawId);
    const total = isRecord(body) ? body.agreedTotal : undefined;
    await this.prices.apply(id, this.priceChoice(total), actorContextForRequest(request));
    redirectToBooking(response, id);
  }

  private priceChoice(value: unknown): PriceChoice {
    const choice = value === "standard" ? "standard" : parseAgreedTotal(value);
    if (choice === undefined) {
      throw new BookingRequestValidationError([
        { field: "agreedTotal", rule: "Enter the agreed total in whole rupees." },
      ]);
    }
    return choice;
  }
}
