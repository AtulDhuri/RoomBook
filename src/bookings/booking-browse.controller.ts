import { Controller, Get, Query, Render, Req } from "@nestjs/common";
import type { Request } from "express";

import { CsrfService } from "../auth/csrf.service";
import { layoutForRequest } from "../auth/layout-view";
import { Roles } from "../auth/permissions";
import { StaffRole } from "../staff/staff-account.entity";
import { AvailabilityService } from "./availability.service";
import { BookingListViewService } from "./booking-list-view.service";
import { hasQueryValues } from "./booking-controller.support";
import { parseAvailabilityQuery } from "./booking.dto";
import { BOOKING_BASE_PATH, BOOKING_ROUTE, BOOKING_VIEWS } from "./booking-http.constants";
import { AvailabilityPageModel, BookingListPageModel } from "./booking-page.models";
import { RoomOptions, RoomOptionsService } from "./room-options.service";

@Controller(BOOKING_ROUTE)
export class BookingsController {
  constructor(
    private readonly roomOptions: RoomOptionsService,
    private readonly bookingListViews: BookingListViewService,
    private readonly availabilityService: AvailabilityService,
    private readonly csrf: CsrfService,
  ) {}

  @Get()
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.list)
  async list(@Req() request: Request, @Query() query: Record<string, unknown>): Promise<BookingListPageModel> {
    const model = await this.bookingListViews.build(query ?? {});
    return { ...layoutForRequest(request, BOOKING_BASE_PATH, this.csrf), ...model };
  }

  @Get("/availability")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.availability)
  async availability(@Req() request: Request, @Query() query: Record<string, unknown>): Promise<AvailabilityPageModel> {
    if (!hasQueryValues(query)) {
      return {
        ...layoutForRequest(request, `${BOOKING_BASE_PATH}/availability`, this.csrf),
        pageTitle: "Check availability",
        searched: false,
        availableRooms: [],
        rooms: [],
        form: { arrivalDate: "", departureDate: "", occupants: "1" },
      };
    }
    const criteria = parseAvailabilityQuery(query);
    const availableRooms = await this.availabilityService.findAvailableRooms(
      criteria.arrivalDate,
      criteria.departureDate,
      criteria.occupants,
    );
    return {
      ...layoutForRequest(request, `${BOOKING_BASE_PATH}/availability`, this.csrf),
      pageTitle: "Check availability",
      searched: true,
      availableRooms,
      rooms: availableRooms,
      form: {
        arrivalDate: criteria.arrivalDate,
        departureDate: criteria.departureDate,
        occupants: String(criteria.occupants),
      },
    };
  }

  @Get("/rooms")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  stayRooms(
    @Query("arrivalDate") arrivalDate?: unknown,
    @Query("departureDate") departureDate?: unknown,
  ): Promise<RoomOptions> {
    return this.roomOptions.forStay(arrivalDate, departureDate);
  }
}
