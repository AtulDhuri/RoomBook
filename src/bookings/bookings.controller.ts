import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Query,
  Render,
  Req,
  Res,
  UseInterceptors,
} from "@nestjs/common";
import type { Request, Response } from "express";

import { CsrfProtected } from "../auth/csrf.guard";
import { parseTaxRule, stayTax } from "../billing/tax";
import { CsrfService } from "../auth/csrf.service";
import { navigationForSession } from "../auth/navigation-policy";
import { Roles } from "../auth/permissions";
import { getRequestSession } from "../auth/session.middleware";
import { getRequestId } from "../common/http/request-id";
import {
  paginate,
  PaginationViewModel,
  parsePagination,
  withoutPagination,
} from "../common/pagination";
import { DEFAULT_PRODUCT_NAME } from "../common/views/handlebars-view";
import { NavigationItem } from "../common/views/view-models";
import { CancellationPolicy } from "../cancellation-policies/cancellation-policy.entity";
import { Guest } from "../guests/guest.entity";
import { Room } from "../rooms/room.entity";
import { StaffRole } from "../staff/staff-account.entity";
import { AvailabilityService, AvailableRoom } from "./availability.service";
import {
  BookingListQueryDto,
  parseAvailabilityQuery,
  parseBookingId,
  parseBookingListQuery,
  parseCreateAdvanceBookingDto,
  parseCreateWalkInBookingDto,
  parseAgreedTotal,
  BookingRequestValidationError,
  CreateWalkInBookingDto,
} from "./booking.dto";
import {
  PRICE_ADJUSTABLE_STATUSES,
  PriceAdjustmentService,
  PriceChoice,
  PriceQuote,
} from "./price-adjustment.service";
import { PropertySettingsService } from "../property/property-settings.service";
import {
  InlineGuestInterceptor,
  InlineGuestRequest,
} from "./inline-guest.interceptor";
import {
  BookingFormOptions,
  BookingQueryService,
  BookingWithDetails,
  BookingListFilters,
} from "./booking-query.service";
import { BookingActorContext, BookingService, RoomBookingExtras } from "./booking.service";
import { RoomOptions, RoomOptionsService } from "./room-options.service";
import { formatMinorUnits, parseExactMoney } from "../common/money/exact-money";
import {
  parseCheckInAction,
  parseCheckOutAction,
  parseStayBookingId,
  StayRequestValidationError,
} from "./stay.dto";
import { StayService } from "./stay.service";
import {
  parseCancelAction,
  parseCancellationBookingId,
  parseNoShowAction,
} from "./cancellation.dto";
import {
  CancellationAssessment,
  CancellationService,
  CancellationValidationError,
} from "./cancellation.service";
import {
  BookingExtensionReview,
  BookingModificationConflictError,
  BookingModificationReview,
  BookingModificationService,
  EarlyCheckOutReview,
} from "./booking-modification.service";
import {
  ModificationRequestValidationError,
  parseEarlyCheckOutForm,
  parseEditBookingForm,
  parseExtendBookingForm,
  parseModificationBookingId,
} from "./modification.dto";
import { FoodNoteService, FoodNoteView } from "./food-note.service";
import { Booking, BookingStatus } from "./booking.entity";
import { Payment } from "../payments/payment.entity";
import {
  PaymentBalanceProjection,
  PaymentService,
} from "../payments/payment.service";

/** Root-relative controller path. Every route allows Admin and Staff. */
export const BOOKING_ROUTE = "bookings";
export const BOOKING_BASE_PATH = `/${BOOKING_ROUTE}`;

/** View names are completed by the Booking view task. */
export const BOOKING_VIEWS = Object.freeze({
  list: "bookings/list",
  availability: "bookings/availability",
  new: "bookings/new",
  walkIn: "bookings/walk-in",
  detail: "bookings/detail",
  checkOut: "bookings/check-out",
  cancel: "bookings/cancel",
  noShow: "bookings/no-show",
  edit: "bookings/edit",
  editReview: "bookings/edit-review",
  extend: "bookings/extend",
  extendReview: "bookings/extend-review",
  earlyCheckOut: "bookings/early-check-out",
} as const);

export const BOOKING_STATUS_OPTIONS = Object.freeze([
  Object.freeze({ value: "confirmed", label: "Confirmed" }),
  Object.freeze({ value: "checked_in", label: "Checked in" }),
  Object.freeze({ value: "checked_out", label: "Checked out" }),
  Object.freeze({ value: "cancelled", label: "Cancelled" }),
  Object.freeze({ value: "no_show", label: "No show" }),
] as const);

interface BookingLayoutModel {
  readonly productName: string;
  readonly displayName: string;
  readonly role: StaffRole;
  readonly navigation: NavigationItem[];
  readonly csrfToken?: string;
}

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

export interface BookingListPageModel extends BookingLayoutModel {
  readonly pageTitle: string;
  readonly bookings: readonly BookingListItem[];
  readonly filters: BookingListQueryDto;
  readonly filterOptions: readonly { value: string; label: string; count: number; active: boolean }[];
  readonly resultCount: number;
  readonly pagination: PaginationViewModel;
  readonly isFiltered: boolean;
}

export interface AvailabilityPageModel extends BookingLayoutModel {
  readonly pageTitle: string;
  readonly searched: boolean;
  readonly availableRooms: readonly AvailableRoom[];
  readonly rooms: readonly AvailableRoom[];
  readonly form: {
    readonly arrivalDate: string;
    readonly departureDate: string;
    readonly occupants: string;
  };
}

export interface AdvanceBookingPageModel extends BookingLayoutModel {
  readonly pageTitle: string;
  readonly formAction: string;
  readonly submitLabel: string;
  readonly guests: readonly Guest[];
  readonly rooms: readonly Room[];
  readonly cancellationPolicies: readonly CancellationPolicy[];
  readonly policies: readonly CancellationPolicy[];
  readonly form: {
    readonly guestId: string;
    readonly roomId: string;
    readonly arrivalDate: string;
    readonly departureDate: string;
    readonly adultCount: string;
    readonly childCount: string;
    readonly cancellationPolicyId: string;
  };
}

export interface WalkInBookingPageModel extends BookingLayoutModel {
  readonly pageTitle: string;
  readonly formAction: string;
  readonly submitLabel: string;
  readonly guests: readonly Guest[];
  readonly rooms: readonly Room[];
  readonly cancellationPolicies: readonly CancellationPolicy[];
  readonly policies: readonly CancellationPolicy[];
  readonly form: {
    readonly guestId: string;
    readonly roomId: string;
    readonly departureDate: string;
    readonly adultCount: string;
    readonly childCount: string;
    readonly cancellationPolicyId: string;
  };
}

export interface BookingDetailPageModel extends BookingLayoutModel {
  /** A no-show can be recorded from the arrival date onwards. */
  readonly canMarkNoShow: boolean;
  /** Tax included in the total, if the booking has any. */
  readonly tax: { readonly name: string; readonly amount: string } | null;
  readonly pageTitle: string;
  readonly canAdjustPrice: boolean;
  readonly booking: BookingWithDetails;
  readonly balance: PaymentBalanceProjection;
  readonly payments: readonly Payment[];
  /** Plain notes shown read-only; they never affect any total. */
  readonly foodNotes: readonly FoodNoteView[];
  readonly hasOutstandingBalance: boolean;
  readonly hasOverpayment: boolean;
}

export interface CheckOutPageModel extends BookingLayoutModel {
  /** The departure date has passed, so the stay must be extended first. */
  readonly overdue: boolean;
  readonly pageTitle: string;
  readonly formAction: string;
  readonly booking: BookingWithDetails;
  /** Session-bound CSRF token for the check-out confirmation form. */
  readonly csrfToken?: string;
}

export interface CancellationPreviewPageModel extends BookingLayoutModel {
  readonly pageTitle: string;
  /** POST target for the confirmation form. */
  readonly formAction: string;
  /** Return link for the labeled cancel action. */
  readonly backHref: string;
  readonly bookingId: string;
  /** Server-computed assessment; the client never supplies a charge. */
  readonly assessment: CancellationAssessment;
  /** Session-bound CSRF token for the confirmation form. */
  readonly csrfToken?: string;
}

export interface BookingEditPageModel extends BookingLayoutModel {
  readonly pageTitle: string;
  readonly formAction: string;
  readonly backHref: string;
  readonly bookingId: string;
  readonly bookingReference: string;
  readonly currentRoomId: string;
  readonly rooms: readonly Room[];
  readonly form: {
    readonly arrivalDate: string;
    readonly departureDate: string;
    readonly roomId: string;
  };
}

export interface BookingEditReviewPageModel extends BookingLayoutModel {
  readonly pageTitle: string;
  readonly formAction: string;
  readonly editHref: string;
  readonly backHref: string;
  readonly bookingId: string;
  readonly review: BookingModificationReview;
  /** Proposed values resubmitted as hidden fields with intent=confirm. */
  readonly form: {
    readonly arrivalDate: string;
    readonly departureDate: string;
    readonly roomId: string;
  };
}

export interface BookingExtendPageModel extends BookingLayoutModel {
  readonly pageTitle: string;
  readonly formAction: string;
  readonly backHref: string;
  readonly bookingId: string;
  readonly bookingReference: string;
  readonly currentDepartureDate: string;
  readonly form: {
    readonly departureDate: string;
  };
}

export interface BookingExtendReviewPageModel extends BookingLayoutModel {
  readonly pageTitle: string;
  readonly formAction: string;
  readonly extendHref: string;
  readonly backHref: string;
  readonly bookingId: string;
  readonly review: BookingExtensionReview;
  readonly form: {
    readonly departureDate: string;
  };
}

export interface EarlyCheckOutPageModel extends BookingLayoutModel {
  readonly pageTitle: string;
  readonly formAction: string;
  readonly backHref: string;
  readonly bookingId: string;
  readonly review: EarlyCheckOutReview;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasQueryValues(query: unknown): boolean {
  if (!isRecord(query)) {
    return false;
  }

  return (
    Object.getOwnPropertyNames(query).length > 0 ||
    Object.getOwnPropertySymbols(query).length > 0
  );
}

function defaultPolicyId(
  policies: readonly CancellationPolicy[],
): string {
  return (
    policies.find((policy) => policy.isDefault === true)?.id ??
    policies[0]?.id ??
    ""
  );
}

/**
 * Both-role availability and Booking routes.
 *
 * Handlers parse strict allowlisted DTOs, derive the actor from the resolved
 * session, and delegate reads to BookingQueryService and writes to
 * BookingService, StayService, and CancellationService (cancellation and
 * no-show previews and confirmed commits).
 */
/** The tax inside a booking's total, or null when there is none. */
function includedTax(booking: BookingWithDetails) {
  const rule = parseTaxRule(booking.taxRule);
  if (rule === null) {
    return null;
  }
  const { tax } = stayTax(
    (booking.nightlyRates ?? []).map(
      (night) => parseExactMoney(night.nightlyRate)?.minorUnits ?? 0,
    ),
    rule,
  );
  return { name: rule.name, amount: formatMinorUnits(tax) };
}

@Controller(BOOKING_ROUTE)
export class BookingsController {
  constructor(
    private readonly roomOptions: RoomOptionsService,
    private readonly bookings: BookingService,
    private readonly csrf: CsrfService,
    private readonly queries: BookingQueryService,
    private readonly availabilityService: AvailabilityService,
    private readonly stay: StayService,
    private readonly payments: PaymentService,
    private readonly foodNoteService: FoodNoteService,
    private readonly cancellation: CancellationService,
    private readonly modifications: BookingModificationService,
    private readonly settings: PropertySettingsService,
    private readonly prices: PriceAdjustmentService,
  ) {}

  @Get()
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.list)
  async list(
    @Req() request: Request,
    @Query() query: Record<string, unknown>,
  ): Promise<BookingListPageModel> {
    const rawQuery = query ?? {};
    const paginationRequest = parsePagination(rawQuery);
    const filters = parseBookingListQuery(
      withoutPagination(rawQuery, "page"),
    );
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
      ? await this.payments.projectBalances(
          page.items.map((booking) => booking.id),
        )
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
          booking.status === "confirmed" &&
          booking.arrivalDate <= businessDate &&
          booking.departureDate > businessDate,
        canCheckOut:
          booking.status === "checked_in" && booking.departureDate === businessDate,
      };
    });
    const options = [
      ["all", "All"], ["arriving_today", "Arriving Today"],
      ["departing_today", "Leaving Today"], ["staying", "Staying Now"],
      ["upcoming", "Upcoming"], ["checked_out", "Checked Out"],
      ["cancelled", "Cancelled"], ["no_show", "No Show"],
    ] as const;
    const matches = (booking: Booking, key: string): boolean => {
      switch (key) {
        case "arriving_today": return booking.arrivalDate === businessDate && !["cancelled", "no_show"].includes(booking.status);
        case "departing_today": return (booking.departureDate === businessDate && ["checked_in", "checked_out"].includes(booking.status)) || (booking.departureDate < businessDate && booking.status === "checked_in");
        case "staying": return booking.status === "checked_in";
        case "upcoming": return booking.status === "confirmed" && booking.departureDate > businessDate;
        case "checked_out": return booking.status === "checked_out";
        case "cancelled": return booking.status === "cancelled";
        case "no_show": return booking.status === "no_show";
        default: return true;
      }
    };
    const selected = filters.filter ?? "all";

    return {
      ...this.layoutModel(request, BOOKING_BASE_PATH),
      pageTitle: "Bookings",
      bookings: items,
      filters,
      filterOptions: options.map(([value, label]) => ({
        value, label, count: countRows.filter((booking) => matches(booking, value)).length,
        active: value === selected,
      })),
      resultCount: page.pagination.totalItems,
      pagination: page.pagination,
      isFiltered: Boolean(filters.q || filters.from || filters.to || filters.filter && filters.filter !== "all" || filters.arrivalDate || filters.status || filters.reference),
    };
  }

  @Get("/availability")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.availability)
  async availability(
    @Req() request: Request,
    @Query() query: Record<string, unknown>,
  ): Promise<AvailabilityPageModel> {
    if (!hasQueryValues(query)) {
      return {
        ...this.layoutModel(
          request,
          `${BOOKING_BASE_PATH}/availability`,
        ),
        pageTitle: "Check availability",
        searched: false,
        availableRooms: [],
        rooms: [],
        form: {
          arrivalDate: "",
          departureDate: "",
          occupants: "1",
        },
      };
    }

    const criteria = parseAvailabilityQuery(query);
    const availableRooms = await this.availabilityService.findAvailableRooms(
      criteria.arrivalDate,
      criteria.departureDate,
      criteria.occupants,
    );

    return {
      ...this.layoutModel(
        request,
        `${BOOKING_BASE_PATH}/availability`,
      ),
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

  /** Free rooms and prices for the booking forms' room cards. */
  @Get("/rooms")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  stayRooms(
    @Query("arrivalDate") arrivalDate?: unknown,
    @Query("departureDate") departureDate?: unknown,
  ): Promise<RoomOptions> {
    return this.roomOptions.forStay(arrivalDate, departureDate);
  }

  /** What the booking popup needs before its first step. */
  @Get("/wizard")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  async wizard(@Req() request: Request) {
    const [{ guests, cancellationPolicies }, businessDate] = await Promise.all([
      this.formOptions(),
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

  /** Current total, or the result of a proposed choice. */
  @Get("/:id/price")
  @Roles(StaffRole.Admin)
  async priceQuote(
    @Param("id") rawId: string,
    @Query("agreedTotal") total?: unknown,
  ): Promise<PriceQuote> {
    return this.prices.quote(
      parseBookingId(rawId),
      total === undefined ? null : this.priceChoice(total),
    );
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
    await this.prices.apply(id, this.priceChoice(total), this.actorContext(request));
    this.redirectToBooking(response, id);
  }

  /** An agreed total in rupees, or "standard" to drop it. */
  private priceChoice(value: unknown): PriceChoice {
    const choice = value === "standard" ? "standard" : parseAgreedTotal(value);
    if (choice === undefined) {
      throw new BookingRequestValidationError([
        { field: "agreedTotal", rule: "Enter the agreed total in whole rupees." },
      ]);
    }
    return choice;
  }

  /** Only an Administrator may agree a price; the advance joins the booking. */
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
              this.payments.recordAdvance(manager, bookings, advance, this.actorContext(request)),
          }
        : {}),
    };
  }

  @Get("/created")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render("bookings/created")
  async created(@Query("ids") ids: unknown, @Req() request: Request) {
    const bookingIds = String(ids ?? "").split(",").slice(0, 10).map(parseBookingId);
    const bookings = await Promise.all(bookingIds.map((id) => this.getBooking(id)));
    const total = bookings.reduce(
      (sum, booking) => sum + (parseExactMoney(booking.accommodationTotal)?.minorUnits ?? 0),
      0,
    );
    return {
      ...this.layoutModel(request, `${BOOKING_BASE_PATH}/created`),
      pageTitle: "Rooms booked",
      bookings,
      total: formatMinorUnits(total),
    };
  }

  @Get("/new")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.new)
  async newBooking(
    @Req() request: Request,
  ): Promise<AdvanceBookingPageModel> {
    const { guests, rooms, cancellationPolicies } =
      await this.formOptions();

    return {
      ...this.layoutModel(request, `${BOOKING_BASE_PATH}/new`),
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
  async create(
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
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
      this.actorContext(request),
      false,
      (request as InlineGuestRequest).createInlineGuest,
      this.bookingExtras(dto, request),
    );
    this.redirectToCreated(response, bookings);
  }

  @Get("/walk-in")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.walkIn)
  async walkIn(
    @Req() request: Request,
  ): Promise<WalkInBookingPageModel> {
    const { guests, rooms, cancellationPolicies } =
      await this.formOptions();

    return {
      ...this.layoutModel(request, `${BOOKING_BASE_PATH}/walk-in`),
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
  async createWalkIn(
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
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
      this.actorContext(request),
      true,
      (request as InlineGuestRequest).createInlineGuest,
      this.bookingExtras(dto, request),
    );
    this.redirectToCreated(response, bookings);
  }

  @Get("/:id")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.detail)
  async detail(
    @Param("id") rawId: string,
    @Req() request: Request,
  ): Promise<BookingDetailPageModel> {
    const bookingId = parseBookingId(rawId);
    const booking = await this.getBooking(bookingId);
    const balance = await this.payments.balanceFor(booking.id);
    const paymentHistory = await this.payments.history(booking.id);
    const foodNotes = await this.foodNoteService.list(booking.id);

    return {
      ...this.layoutModel(request, `${BOOKING_BASE_PATH}/${booking.id}`),
      pageTitle: "Booking details",
      booking,
      canAdjustPrice:
        getRequestSession(request)?.account?.role === StaffRole.Admin &&
        PRICE_ADJUSTABLE_STATUSES.includes(booking.status),
      canMarkNoShow:
        booking.status === "confirmed" &&
        (await this.settings.getBusinessDate()) >= String(booking.arrivalDate),
      tax: includedTax(booking),
      balance,
      payments: paymentHistory,
      foodNotes,
      hasOutstandingBalance: balance.outstandingBalance !== "0.00",
      hasOverpayment: balance.overpaymentAmount !== "0.00",
    };
  }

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
    const booking = await this.stay.checkIn(
      bookingId,
      this.stayActorContext(request),
    );

    this.redirectToBooking(response, booking.id);
  }

  @Get("/:id/check-out")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.checkOut)
  async checkOutForm(
    @Param("id") rawId: string,
    @Req() request: Request,
  ): Promise<CheckOutPageModel> {
    const bookingId = parseStayBookingId(rawId);
    const booking = await this.getBooking(bookingId);

    return {
      ...this.layoutModel(request, `${BOOKING_BASE_PATH}/${booking.id}`),
      pageTitle: "Check out",
      formAction: `${BOOKING_BASE_PATH}/${booking.id}/check-out`,
      booking,
      overdue:
        booking.status === "checked_in" &&
        (await this.settings.getBusinessDate()) > String(booking.departureDate),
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
    const booking = await this.stay.checkOut(
      bookingId,
      this.stayActorContext(request),
    );

    this.redirectToBooking(response, booking.id);
  }

  @Get("/:id/cancel")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.cancel)
  async cancelForm(
    @Param("id") rawId: string,
    @Req() request: Request,
  ): Promise<CancellationPreviewPageModel> {
    const bookingId = parseCancellationBookingId(rawId);
    const assessment =
      await this.cancellation.previewCancellation(bookingId);

    return {
      ...this.layoutModel(request, `${BOOKING_BASE_PATH}/${bookingId}`),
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
    const outcome = await this.cancellation.cancelBooking(
      bookingId,
      this.cancellationActorContext(request),
    );

    this.redirectToBooking(response, outcome.booking.id);
  }

  @Get("/:id/no-show")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.noShow)
  async noShowForm(
    @Param("id") rawId: string,
    @Req() request: Request,
  ): Promise<CancellationPreviewPageModel> {
    const bookingId = parseCancellationBookingId(rawId);
    const assessment = await this.cancellation.previewNoShow(bookingId);

    return {
      ...this.layoutModel(request, `${BOOKING_BASE_PATH}/${bookingId}`),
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
    const outcome = await this.cancellation.markNoShow(
      bookingId,
      this.cancellationActorContext(request),
    );

    this.redirectToBooking(response, outcome.booking.id);
  }

  @Get("/:id/edit")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.edit)
  async editForm(
    @Param("id") rawId: string,
    @Req() request: Request,
  ): Promise<BookingEditPageModel> {
    const bookingId = parseModificationBookingId(rawId);
    const booking = await this.getBooking(bookingId);

    if (booking.status !== "confirmed") {
      throw new BookingModificationConflictError(
        "BOOKING_MODIFICATION_STATUS_INVALID",
        "Only a confirmed booking can have its dates or room changed.",
      );
    }

    const { rooms } = await this.formOptions();

    return {
      ...this.layoutModel(request, `${BOOKING_BASE_PATH}/${booking.id}`),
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
      const review = await this.modifications.reviewModification(
        bookingId,
        command,
      );
      const model: BookingEditReviewPageModel = {
        ...this.layoutModel(request, `${BOOKING_BASE_PATH}/${bookingId}`),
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

      // A review is a read-only preview, not a created resource: HTTP 200.
      response.status(200).render(BOOKING_VIEWS.editReview, model);
      return;
    }

    // The confirm form is only reachable from a review page that showed the
    // proposed total, so the operator's confirmation is explicit here.
    const outcome = await this.modifications.commitModification(
      bookingId,
      { ...command, confirmTotalChange: true },
      this.modificationActorContext(request),
    );

    this.redirectToBooking(response, outcome.booking.id);
  }

  @Get("/:id/extend")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.extend)
  async extendForm(
    @Param("id") rawId: string,
    @Req() request: Request,
  ): Promise<BookingExtendPageModel> {
    const bookingId = parseModificationBookingId(rawId);
    const booking = await this.getBooking(bookingId);

    if (booking.status !== "confirmed" && booking.status !== "checked_in") {
      throw new BookingModificationConflictError(
        "BOOKING_MODIFICATION_STATUS_INVALID",
        "Only a confirmed or checked-in booking can be extended.",
      );
    }

    return {
      ...this.layoutModel(request, `${BOOKING_BASE_PATH}/${booking.id}`),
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
      const review = await this.modifications.reviewExtension(
        bookingId,
        command,
      );
      const model: BookingExtendReviewPageModel = {
        ...this.layoutModel(request, `${BOOKING_BASE_PATH}/${bookingId}`),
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
      this.modificationActorContext(request),
    );

    this.redirectToBooking(response, outcome.booking.id);
  }

  @Get("/:id/early-check-out")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(BOOKING_VIEWS.earlyCheckOut)
  async earlyCheckOutForm(
    @Param("id") rawId: string,
    @Req() request: Request,
  ): Promise<EarlyCheckOutPageModel> {
    const bookingId = parseModificationBookingId(rawId);
    const review = await this.modifications.reviewEarlyCheckOut(bookingId);

    return {
      ...this.layoutModel(request, `${BOOKING_BASE_PATH}/${bookingId}`),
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
      this.modificationActorContext(request),
    );

    this.redirectToBooking(response, outcome.booking.id);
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

  private async getBooking(bookingId: string): Promise<BookingWithDetails> {
    if (typeof this.queries.getBooking === "function") {
      return this.queries.getBooking(bookingId);
    }

    return this.queries.get(bookingId);
  }

  private async formOptions(): Promise<BookingFormOptions> {
    if (typeof this.queries.getBookingFormOptions === "function") {
      return this.queries.getBookingFormOptions();
    }

    if (typeof this.queries.getFormOptions === "function") {
      return this.queries.getFormOptions();
    }

    const [guests, rooms, cancellationPolicies] = await Promise.all([
      this.queries.getActiveGuests(),
      this.queries.getActiveRooms(),
      this.queries.getActiveCancellationPolicies(),
    ]);

    return { guests, rooms, cancellationPolicies };
  }

  /** One room opens its booking; several open a list of them. */
  private redirectToCreated(
    response: Response,
    bookings: readonly { readonly id: string }[],
  ): void {
    if (bookings.length === 1) {
      this.redirectToBooking(response, bookings[0].id);
      return;
    }
    const ids = bookings.map((booking) => booking.id).join(",");
    response.redirect(303, `${BOOKING_BASE_PATH}/created?ids=${ids}`);
  }

  private actorContext(request: Request): BookingActorContext {
    const session = getRequestSession(request);

    return {
      actorStaffAccountId: session?.staffAccountId ?? null,
      actorLoginIdentifier: null,
      sourceIp:
        request.ip ?? request.socket?.remoteAddress ?? "unknown",
      requestId: getRequestId(request),
    };
  }

  /** Stay mutations require an actor from the resolved session. */
  private stayActorContext(request: Request): BookingActorContext {
    const session = getRequestSession(request);

    if (
      session === null ||
      typeof session.staffAccountId !== "string" ||
      session.staffAccountId.trim().length === 0
    ) {
      throw new StayRequestValidationError([
        {
          field: "actor",
          rule: "An authenticated staff account is required.",
        },
      ]);
    }

    return this.actorContext(request);
  }

  /** Cancellation and no-show require an actor from the resolved session. */
  private cancellationActorContext(request: Request): BookingActorContext {
    const session = getRequestSession(request);

    if (
      session === null ||
      typeof session.staffAccountId !== "string" ||
      session.staffAccountId.trim().length === 0
    ) {
      throw new CancellationValidationError([
        {
          field: "actor",
          rule: "An authenticated staff account is required.",
        },
      ]);
    }

    return this.actorContext(request);
  }

  /** Modification routes require an actor from the resolved session. */
  private modificationActorContext(request: Request): BookingActorContext {
    const session = getRequestSession(request);

    if (
      session === null ||
      typeof session.staffAccountId !== "string" ||
      session.staffAccountId.trim().length === 0
    ) {
      throw new ModificationRequestValidationError([
        {
          field: "actor",
          rule: "An authenticated staff account is required.",
        },
      ]);
    }

    return this.actorContext(request);
  }

  private layoutModel(
    request: Request,
    currentPath: string,
  ): BookingLayoutModel {
    const session = getRequestSession(request);
    const csrfToken = this.csrfToken(request);

    return {
      productName: DEFAULT_PRODUCT_NAME,
      displayName: session?.account?.displayName ?? "",
      role: session?.account?.role ?? StaffRole.Staff,
      navigation: navigationForSession(session, currentPath),
      ...(csrfToken !== undefined ? { csrfToken } : {}),
    };
  }

  private csrfToken(request: Request): string | undefined {
    const session = getRequestSession(request);
    if (session === null) {
      return undefined;
    }

    try {
      return this.csrf.createToken(session);
    } catch {
      return undefined;
    }
  }

  private redirectToBooking(
    response: Response,
    bookingId: string,
  ): void {
    response.redirect(303, `${BOOKING_BASE_PATH}/${bookingId}`);
  }
}

export { BookingsController as BookingController };