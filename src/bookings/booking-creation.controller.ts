import { Body, Controller, ForbiddenException, Get, Post, Render, Req, Res, UseInterceptors } from "@nestjs/common";
import type { Request, Response } from "express";

import { CsrfProtected } from "../auth/csrf.guard";
import { CsrfService } from "../auth/csrf.service";
import { layoutForRequest } from "../auth/layout-view";
import { Roles } from "../auth/permissions";
import { actorContextForRequest } from "../auth/request-context";
import { getRequestSession } from "../auth/session.middleware";
import { PaymentService } from "../payments/payment.service";
import { PropertySettingsService } from "../property/property-settings.service";
import { StaffRole } from "../staff/staff-account.entity";
import { defaultPolicyId, getFormOptions, redirectToBooking } from "./booking-controller.support";
import { CreateWalkInBookingDto, parseCreateAdvanceBookingDto, parseCreateWalkInBookingDto } from "./booking.dto";
import { BOOKING_BASE_PATH, BOOKING_ROUTE, BOOKING_VIEWS } from "./booking-http.constants";
import { AdvanceBookingPageModel, WalkInBookingPageModel } from "./booking-page.models";
import { BookingQueryService } from "./booking-query.service";
import { BookingService, RoomBookingExtras } from "./booking.service";
import { InlineGuestInterceptor, InlineGuestRequest } from "./inline-guest.interceptor";

@Controller(BOOKING_ROUTE)
export class BookingCreationController {
  constructor(
    private readonly bookings: BookingService,
    private readonly queries: BookingQueryService,
    private readonly settings: PropertySettingsService,
    private readonly payments: PaymentService,
    private readonly csrf: CsrfService,
  ) {}

  @Get("/wizard")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  async wizard(@Req() request: Request) {
    const [{ guests, cancellationPolicies }, businessDate] = await Promise.all([
      getFormOptions(this.queries),
      this.settings.getBusinessDate(),
    ]);
    const session = getRequestSession(request);
    return {
      csrfToken: session ? this.csrf.createToken(session) : "",
      businessDate,
      canEditPrice: session?.account?.role === StaffRole.Admin,
      guests: guests.map((guest) => ({
        id: guest.id,
        name: guest.fullName,
        phone: guest.phone ?? "",
        city: guest.address ?? "",
      })),
      policies: cancellationPolicies.map((policy) => ({
        id: policy.id,
        name: policy.name,
        isDefault: policy.id === defaultPolicyId(cancellationPolicies),
      })),
    };
  }

  @Get("/new")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.new)
  async newBooking(@Req() request: Request): Promise<AdvanceBookingPageModel> {
    const { guests, rooms, cancellationPolicies } = await getFormOptions(this.queries);
    return {
      ...layoutForRequest(request, `${BOOKING_BASE_PATH}/new`, this.csrf),
      pageTitle: "New advance booking",
      formAction: BOOKING_BASE_PATH,
      submitLabel: "Create booking",
      guests,
      rooms,
      cancellationPolicies,
      policies: cancellationPolicies,
      form: {
        guestId: "",
        roomId: "",
        arrivalDate: "",
        departureDate: "",
        adultCount: "1",
        childCount: "0",
        cancellationPolicyId: defaultPolicyId(cancellationPolicies),
      },
    };
  }

  @Post()
  @UseInterceptors(InlineGuestInterceptor)
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async create(@Body() body: unknown, @Req() request: Request, @Res() response: Response): Promise<void> {
    const dto = parseCreateAdvanceBookingDto(body);
    const bookings = await this.bookings.createRoomBookings(
      {
        guestId: dto.guestId,
        roomIds: dto.roomIds,
        arrivalDate: dto.arrivalDate,
        departureDate: dto.departureDate,
        adultCount: dto.adultCount,
        childCount: dto.childCount,
        cancellationPolicyId: dto.cancellationPolicyId,
      },
      actorContextForRequest(request),
      false,
      (request as InlineGuestRequest).createInlineGuest,
      this.bookingExtras(dto, request),
    );
    this.redirectToCreated(response, bookings);
  }

  @Get("/walk-in")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.walkIn)
  async walkIn(@Req() request: Request): Promise<WalkInBookingPageModel> {
    const { guests, rooms, cancellationPolicies } = await getFormOptions(this.queries);
    return {
      ...layoutForRequest(request, `${BOOKING_BASE_PATH}/walk-in`, this.csrf),
      pageTitle: "New walk-in booking",
      formAction: `${BOOKING_BASE_PATH}/walk-in`,
      submitLabel: "Create and check in",
      guests,
      rooms,
      cancellationPolicies,
      policies: cancellationPolicies,
      form: {
        guestId: "",
        roomId: "",
        departureDate: "",
        adultCount: "1",
        childCount: "0",
        cancellationPolicyId: defaultPolicyId(cancellationPolicies),
      },
    };
  }

  @Post("/walk-in")
  @UseInterceptors(InlineGuestInterceptor)
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async createWalkIn(@Body() body: unknown, @Req() request: Request, @Res() response: Response): Promise<void> {
    const dto = parseCreateWalkInBookingDto(body);
    const bookings = await this.bookings.createRoomBookings(
      {
        guestId: dto.guestId,
        roomIds: dto.roomIds,
        departureDate: dto.departureDate,
        adultCount: dto.adultCount,
        childCount: dto.childCount,
        cancellationPolicyId: dto.cancellationPolicyId,
      },
      actorContextForRequest(request),
      true,
      (request as InlineGuestRequest).createInlineGuest,
      this.bookingExtras(dto, request),
    );
    this.redirectToCreated(response, bookings);
  }

  private bookingExtras(
    dto: Pick<CreateWalkInBookingDto, "agreedTotal" | "advance">,
    request: Request,
  ): RoomBookingExtras {
    if (dto.agreedTotal && getRequestSession(request)?.account?.role !== StaffRole.Admin) {
      throw new ForbiddenException("Only an administrator can change the price.");
    }
    const advance = dto.advance;
    return {
      agreedTotal: dto.agreedTotal,
      ...(advance
        ? {
            onCreated: (manager, bookings) =>
              this.payments.recordAdvance(manager, bookings, advance, actorContextForRequest(request)),
          }
        : {}),
    };
  }

  private redirectToCreated(response: Response, bookings: readonly { readonly id: string }[]): void {
    if (bookings.length === 1) {
      redirectToBooking(response, bookings[0].id);
      return;
    }
    const ids = bookings.map((booking) => booking.id).join(",");
    response.redirect(303, `${BOOKING_BASE_PATH}/created?ids=${ids}`);
  }
}
