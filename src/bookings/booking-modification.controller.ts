import { Body, Controller, Get, Param, Post, Render, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";

import { CsrfProtected } from "../auth/csrf.guard";
import { CsrfService } from "../auth/csrf.service";
import { layoutForRequest } from "../auth/layout-view";
import { Roles } from "../auth/permissions";
import { StaffRole } from "../staff/staff-account.entity";
import { getBooking, getFormOptions, modificationActorContext, redirectToBooking } from "./booking-controller.support";
import { BOOKING_BASE_PATH, BOOKING_ROUTE, BOOKING_VIEWS } from "./booking-http.constants";
import {
  BookingEditPageModel,
  BookingEditReviewPageModel,
  BookingExtendPageModel,
  BookingExtendReviewPageModel,
  EarlyCheckOutPageModel,
} from "./booking-page.models";
import { BookingModificationConflictError, BookingModificationService } from "./booking-modification.service";
import { BookingQueryService } from "./booking-query.service";
import {
  parseEarlyCheckOutForm,
  parseEditBookingForm,
  parseExtendBookingForm,
  parseModificationBookingId,
} from "./modification.dto";

@Controller(BOOKING_ROUTE)
export class BookingModificationController {
  constructor(
    private readonly modifications: BookingModificationService,
    private readonly queries: BookingQueryService,
    private readonly csrf: CsrfService,
  ) {}

  @Get("/:id/edit")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.edit)
  async editForm(@Param("id") rawId: string, @Req() request: Request): Promise<BookingEditPageModel> {
    const bookingId = parseModificationBookingId(rawId);
    const booking = await getBooking(this.queries, bookingId);
    if (booking.status !== "confirmed") {
      throw new BookingModificationConflictError(
        "BOOKING_MODIFICATION_STATUS_INVALID",
        "Only a confirmed booking can have its dates or room changed.",
      );
    }
    const { rooms } = await getFormOptions(this.queries);
    return {
      ...layoutForRequest(request, `${BOOKING_BASE_PATH}/${booking.id}`, this.csrf),
      pageTitle: "Change dates or room",
      formAction: `${BOOKING_BASE_PATH}/${booking.id}/edit`,
      backHref: `${BOOKING_BASE_PATH}/${booking.id}`,
      bookingId: booking.id,
      bookingReference: booking.bookingReference,
      currentRoomId: booking.roomId,
      rooms,
      form: {
        arrivalDate: booking.arrivalDate,
        departureDate: booking.departureDate,
        roomId: booking.roomId,
      },
    };
  }

  @Post("/:id/edit")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async edit(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const bookingId = parseModificationBookingId(rawId);
    const dto = parseEditBookingForm(body);
    const command = {
      arrivalDate: dto.arrivalDate,
      departureDate: dto.departureDate,
      roomId: dto.roomId,
    };
    if (dto.intent === "review") {
      const review = await this.modifications.reviewModification(bookingId, command);
      const model: BookingEditReviewPageModel = {
        ...layoutForRequest(request, `${BOOKING_BASE_PATH}/${bookingId}`, this.csrf),
        pageTitle: "Review changes",
        formAction: `${BOOKING_BASE_PATH}/${bookingId}/edit`,
        editHref: `${BOOKING_BASE_PATH}/${bookingId}/edit`,
        backHref: `${BOOKING_BASE_PATH}/${bookingId}`,
        bookingId,
        review,
        form: {
          arrivalDate: review.newArrivalDate,
          departureDate: review.newDepartureDate,
          roomId: review.newRoomId,
        },
      };
      response.status(200).render(BOOKING_VIEWS.editReview, model);
      return;
    }
    const outcome = await this.modifications.commitModification(
      bookingId,
      { ...command, confirmTotalChange: true },
      modificationActorContext(request),
    );
    redirectToBooking(response, outcome.booking.id);
  }

  @Get("/:id/extend")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.extend)
  async extendForm(@Param("id") rawId: string, @Req() request: Request): Promise<BookingExtendPageModel> {
    const bookingId = parseModificationBookingId(rawId);
    const booking = await getBooking(this.queries, bookingId);
    if (booking.status !== "confirmed" && booking.status !== "checked_in") {
      throw new BookingModificationConflictError(
        "BOOKING_MODIFICATION_STATUS_INVALID",
        "Only a confirmed or checked-in booking can be extended.",
      );
    }
    return {
      ...layoutForRequest(request, `${BOOKING_BASE_PATH}/${booking.id}`, this.csrf),
      pageTitle: "Extend stay",
      formAction: `${BOOKING_BASE_PATH}/${booking.id}/extend`,
      backHref: `${BOOKING_BASE_PATH}/${booking.id}`,
      bookingId: booking.id,
      bookingReference: booking.bookingReference,
      currentDepartureDate: booking.departureDate,
      form: { departureDate: "" },
    };
  }

  @Post("/:id/extend")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async extend(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const bookingId = parseModificationBookingId(rawId);
    const dto = parseExtendBookingForm(body);
    const command = { departureDate: dto.departureDate };
    if (dto.intent === "review") {
      const review = await this.modifications.reviewExtension(bookingId, command);
      const model: BookingExtendReviewPageModel = {
        ...layoutForRequest(request, `${BOOKING_BASE_PATH}/${bookingId}`, this.csrf),
        pageTitle: "Review extension",
        formAction: `${BOOKING_BASE_PATH}/${bookingId}/extend`,
        extendHref: `${BOOKING_BASE_PATH}/${bookingId}/extend`,
        backHref: `${BOOKING_BASE_PATH}/${bookingId}`,
        bookingId,
        review,
        form: { departureDate: review.newDepartureDate },
      };
      response.status(200).render(BOOKING_VIEWS.extendReview, model);
      return;
    }
    const outcome = await this.modifications.commitExtension(
      bookingId,
      { ...command, confirmTotalChange: true },
      modificationActorContext(request),
    );
    redirectToBooking(response, outcome.booking.id);
  }

  @Get("/:id/early-check-out")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.earlyCheckOut)
  async earlyCheckOutForm(@Param("id") rawId: string, @Req() request: Request): Promise<EarlyCheckOutPageModel> {
    const bookingId = parseModificationBookingId(rawId);
    const review = await this.modifications.reviewEarlyCheckOut(bookingId);
    return {
      ...layoutForRequest(request, `${BOOKING_BASE_PATH}/${bookingId}`, this.csrf),
      pageTitle: "Early check-out",
      formAction: `${BOOKING_BASE_PATH}/${bookingId}/early-check-out`,
      backHref: `${BOOKING_BASE_PATH}/${bookingId}`,
      bookingId,
      review,
    };
  }

  @Post("/:id/early-check-out")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async earlyCheckOut(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const bookingId = parseModificationBookingId(rawId);
    parseEarlyCheckOutForm(body);
    const outcome = await this.modifications.commitEarlyCheckOut(
      bookingId,
      { confirmTotalChange: true },
      modificationActorContext(request),
    );
    redirectToBooking(response, outcome.booking.id);
  }
}
