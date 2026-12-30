import { Body, Controller, Get, Param, Post, Render, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";

import { CsrfProtected } from "../auth/csrf.guard";
import { CsrfService } from "../auth/csrf.service";
import { layoutForRequest } from "../auth/layout-view";
import { Roles } from "../auth/permissions";
import { StaffRole } from "../staff/staff-account.entity";
import { cancellationActorContext, redirectToBooking } from "./booking-controller.support";
import { BOOKING_BASE_PATH, BOOKING_ROUTE, BOOKING_VIEWS } from "./booking-http.constants";
import { CancellationPreviewPageModel } from "./booking-page.models";
import { parseCancelAction, parseCancellationBookingId, parseNoShowAction } from "./cancellation.dto";
import { CancellationService } from "./cancellation.service";

@Controller(BOOKING_ROUTE)
export class BookingCancellationController {
  constructor(
    private readonly cancellation: CancellationService,
    private readonly csrf: CsrfService,
  ) {}

  @Get("/:id/cancel")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.cancel)
  async cancelForm(@Param("id") rawId: string, @Req() request: Request): Promise<CancellationPreviewPageModel> {
    const bookingId = parseCancellationBookingId(rawId);
    const assessment = await this.cancellation.previewCancellation(bookingId);
    return {
      ...layoutForRequest(request, `${BOOKING_BASE_PATH}/${bookingId}`, this.csrf),
      pageTitle: "Cancel booking",
      formAction: `${BOOKING_BASE_PATH}/${bookingId}/cancel`,
      backHref: `${BOOKING_BASE_PATH}/${bookingId}`,
      bookingId,
      assessment,
    };
  }

  @Post("/:id/cancel")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async cancel(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const bookingId = parseCancellationBookingId(rawId);
    parseCancelAction(body);
    const outcome = await this.cancellation.cancelBooking(bookingId, cancellationActorContext(request));
    redirectToBooking(response, outcome.booking.id);
  }

  @Get("/:id/no-show")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.noShow)
  async noShowForm(@Param("id") rawId: string, @Req() request: Request): Promise<CancellationPreviewPageModel> {
    const bookingId = parseCancellationBookingId(rawId);
    const assessment = await this.cancellation.previewNoShow(bookingId);
    return {
      ...layoutForRequest(request, `${BOOKING_BASE_PATH}/${bookingId}`, this.csrf),
      pageTitle: "Mark as no-show",
      formAction: `${BOOKING_BASE_PATH}/${bookingId}/no-show`,
      backHref: `${BOOKING_BASE_PATH}/${bookingId}`,
      bookingId,
      assessment,
    };
  }

  @Post("/:id/no-show")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async noShow(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const bookingId = parseCancellationBookingId(rawId);
    parseNoShowAction(body);
    const outcome = await this.cancellation.markNoShow(bookingId, cancellationActorContext(request));
    redirectToBooking(response, outcome.booking.id);
  }
}
