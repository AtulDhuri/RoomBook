import { Body, Controller, Get, Optional, Param, Post, Query, Render, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";

import { CsrfProtected } from "../auth/csrf.guard";
import { CsrfService } from "../auth/csrf.service";
import { layoutForRequest } from "../auth/layout-view";
import { Roles } from "../auth/permissions";
import { actorContextForRequest } from "../auth/request-context";
import { paginate, PaginationViewModel, parsePagination, withoutPagination } from "../common/pagination";
import { FeedbackViewModel, LayoutViewModel } from "../common/views/view-models";
import { StaffRole } from "../staff/staff-account.entity";
import { parseCreateGuestDto, parseGuestId, parseGuestStatusDto, parseUpdateGuestDto } from "./guest.dto";
import {
  parseCreateGuestPreferenceDto,
  parseDeleteGuestPreferenceDto,
  parseGuestPreferenceId,
  parseUpdateGuestPreferenceDto,
} from "./guest-preference.dto";
import { GuestPreferenceService, GuestPreferenceView } from "./guest-preference.service";
import { GuestSummaryService, GuestSummaryView } from "./guest-summary.service";
import { GuestService, GuestView } from "./guest.service";

/** Root-relative controller path. Every route allows Admin and Staff. */
export const GUEST_ROUTE = "guests";
export const GUEST_BASE_PATH = `/${GUEST_ROUTE}`;

/** Guest view names. */
export const GUEST_VIEWS = Object.freeze({
  list: "guests/list",
  new: "guests/new",
  detail: "guests/detail",
  edit: "guests/edit",
} as const);

/** Fixed post/redirect/get notices. Query values never become display text. */
export const GUEST_NOTICES = Object.freeze({
  "guest-created": "Guest added.",
  "guest-updated": "Guest details saved.",
  "guest-deactivated": "Guest deactivated.",
  "guest-reactivated": "Guest reactivated.",
} as const);

export type GuestNotice = keyof typeof GUEST_NOTICES;

export interface GuestListPageModel extends LayoutViewModel {
  readonly pageTitle: string;
  readonly guests: readonly GuestSummaryView[];
  readonly search: string;
  readonly resultCount: number;
  readonly pagination: PaginationViewModel;
  readonly feedback?: FeedbackViewModel;
}

export interface GuestDetailPageModel extends LayoutViewModel {
  readonly pageTitle: string;
  readonly guest: GuestView;
  readonly summary: GuestSummaryView;
  readonly preferences: readonly GuestPreferenceView[];
  readonly preferencesEnabled: boolean;
  readonly feedback?: FeedbackViewModel;
}

export interface GuestFormPageModel extends LayoutViewModel {
  readonly pageTitle: string;
  readonly formAction: string;
  readonly submitLabel: string;
  readonly guest?: GuestView;
  readonly form: {
    readonly fullName: string;
    readonly phone: string;
    readonly email: string;
    readonly address: string;
    readonly identityReference: string;
  };
}

function isGuestNotice(value: unknown): value is GuestNotice {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(GUEST_NOTICES, value);
}

function firstQueryValue(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  if (Array.isArray(value)) {
    return typeof value[0] === "string" ? value[0] : "";
  }

  return "";
}

/**
 * Guest pages and form endpoints for both roles.
 *
 * Handlers parse strict allowlisted DTOs, resolve the session actor, and
 * delegate writes to GuestService. There is deliberately no delete route:
 * guests are deactivated and reactivated to preserve history.
 */
@Controller(GUEST_ROUTE)
export class GuestsController {
  constructor(
    private readonly guests: GuestService,
    private readonly csrf: CsrfService,
    @Optional()
    private readonly guestPreferences?: GuestPreferenceService,
    @Optional()
    private readonly guestSummaries?: GuestSummaryService,
  ) {}

  @Get()
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(GUEST_VIEWS.list)
  async list(@Req() request: Request, @Query() query: Record<string, unknown>): Promise<GuestListPageModel> {
    const rawQuery = query ?? {};
    const paginationRequest = parsePagination(rawQuery);
    const listQuery = withoutPagination(rawQuery, "page");
    const search = firstQueryValue(listQuery.q ?? listQuery.search).trim();
    const guestRows = search.length === 0 ? await this.guests.listGuests() : await this.guests.searchGuests(search);
    const page = paginate(guestRows, paginationRequest, {
      basePath: GUEST_BASE_PATH,
      query: search ? { q: search } : {},
      label: "Guests pagination",
    });

    const summarized = this.guestSummaries
      ? await this.guestSummaries.list(page.items)
      : page.items.map((guest) => ({
          ...guest,
          initials: "",
          bookingCount: 0,
          currentStatusKind: "none" as const,
          currentStatusText: "No stays yet",
          currentRoomNumber: "",
          currentDate: "",
          balance: "0.00",
          hasBalance: false,
          totalPaid: "0.00",
          bookings: [],
        }));
    const model: GuestListPageModel = {
      ...layoutForRequest(request, GUEST_BASE_PATH, this.csrf),
      pageTitle: "Guests",
      guests: summarized,
      search,
      resultCount: page.pagination.totalItems,
      pagination: page.pagination,
    };

    const notice = query?.notice;
    if (isGuestNotice(notice)) {
      return {
        ...model,
        feedback: {
          kind: "success",
          text: GUEST_NOTICES[notice],
        },
      };
    }

    return model;
  }

  @Get("/new")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(GUEST_VIEWS.new)
  newGuest(@Req() request: Request): GuestFormPageModel {
    return {
      ...layoutForRequest(request, `${GUEST_BASE_PATH}/new`, this.csrf),
      pageTitle: "Add guest",
      formAction: GUEST_BASE_PATH,
      submitLabel: "Add guest",
      form: {
        fullName: "",
        phone: "",
        email: "",
        address: "",
        identityReference: "",
      },
    };
  }

  @Post()
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async create(@Body() body: unknown, @Req() request: Request, @Res() response: Response): Promise<void> {
    const dto = parseCreateGuestDto(body);

    await this.guests.createGuest(
      {
        fullName: dto.fullName,
        phone: dto.phone,
        email: dto.email,
        address: dto.address,
        identityReference: dto.identityReference,
      },
      actorContextForRequest(request),
    );

    this.redirect(response, "guest-created");
  }

  @Get("/:id")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(GUEST_VIEWS.detail)
  async detail(@Param("id") rawId: string, @Req() request: Request): Promise<GuestDetailPageModel> {
    const guestId = parseGuestId(rawId);
    const guest = await this.guests.getGuest(guestId);
    const preferences = this.guestPreferences === undefined ? [] : await this.guestPreferences.list(guestId);

    return {
      ...layoutForRequest(request, `${GUEST_BASE_PATH}/${guest.id}`, this.csrf),
      pageTitle: "Guest details",
      guest,
      summary: this.guestSummaries
        ? await this.guestSummaries.get(guest)
        : {
            ...guest,
            initials: "",
            bookingCount: 0,
            currentStatusKind: "none",
            currentStatusText: "No stays yet",
            currentRoomNumber: "",
            currentDate: "",
            balance: "0.00",
            hasBalance: false,
            totalPaid: "0.00",
            bookings: [],
          },
      preferences,
      preferencesEnabled: this.guestPreferences !== undefined,
    };
  }

  @Post("/:id/preferences")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async createPreference(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const guestId = parseGuestId(rawId);
    const dto = parseCreateGuestPreferenceDto(body);

    await this.preferenceService().create(
      guestId,
      {
        category: dto.category,
        details: dto.details,
      },
      actorContextForRequest(request),
    );

    this.redirectToGuest(response, guestId);
  }

  @Post("/:id/preferences/:preferenceId")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async updatePreference(
    @Param("id") rawId: string,
    @Param("preferenceId") rawPreferenceId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const guestId = parseGuestId(rawId);
    const preferenceId = parseGuestPreferenceId(rawPreferenceId);
    const dto = parseUpdateGuestPreferenceDto(body);

    await this.preferenceService().update(
      guestId,
      preferenceId,
      {
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.details !== undefined ? { details: dto.details } : {}),
      },
      actorContextForRequest(request),
    );

    this.redirectToGuest(response, guestId);
  }

  @Post("/:id/preferences/:preferenceId/delete")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async removePreference(
    @Param("id") rawId: string,
    @Param("preferenceId") rawPreferenceId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const guestId = parseGuestId(rawId);
    const preferenceId = parseGuestPreferenceId(rawPreferenceId);
    parseDeleteGuestPreferenceDto(body);

    await this.preferenceService().remove(guestId, preferenceId, actorContextForRequest(request));

    this.redirectToGuest(response, guestId);
  }

  @Get("/:id/edit")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(GUEST_VIEWS.edit)
  async edit(@Param("id") rawId: string, @Req() request: Request): Promise<GuestFormPageModel> {
    const guestId = parseGuestId(rawId);
    const guest = await this.guests.getGuest(guestId);

    return {
      ...layoutForRequest(request, `${GUEST_BASE_PATH}/${guest.id}/edit`, this.csrf),
      pageTitle: "Edit guest",
      formAction: `${GUEST_BASE_PATH}/${guest.id}`,
      submitLabel: "Save changes",
      guest,
      form: {
        fullName: guest.fullName,
        phone: guest.phone ?? "",
        email: guest.email ?? "",
        address: guest.address ?? "",
        identityReference: guest.identityReference ?? "",
      },
    };
  }

  @Post("/:id")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async update(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const guestId = parseGuestId(rawId);
    const dto = parseUpdateGuestDto(body);

    await this.guests.updateGuest(
      guestId,
      {
        ...(dto.fullName !== undefined ? { fullName: dto.fullName } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
        ...(dto.email !== undefined ? { email: dto.email } : {}),
        ...(dto.address !== undefined ? { address: dto.address } : {}),
        ...(dto.identityReference !== undefined ? { identityReference: dto.identityReference } : {}),
      },
      actorContextForRequest(request),
    );

    this.redirect(response, "guest-updated");
  }

  @Post("/:id/status")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async changeStatus(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const guestId = parseGuestId(rawId);
    const dto = parseGuestStatusDto(body);
    const guest = await this.guests.setGuestStatus(guestId, dto.status, actorContextForRequest(request));

    this.redirect(response, guest.isActive ? "guest-reactivated" : "guest-deactivated");
  }

  private preferenceService(): GuestPreferenceService {
    if (this.guestPreferences === undefined) {
      throw new Error("Guest preference service is not available.");
    }

    return this.guestPreferences;
  }

  private redirect(response: Response, notice: GuestNotice): void {
    response.redirect(303, `${GUEST_BASE_PATH}?notice=${encodeURIComponent(notice)}`);
  }

  private redirectToGuest(response: Response, guestId: string): void {
    response.redirect(303, `${GUEST_BASE_PATH}/${guestId}`);
  }
}

/** Alias used by module and route registration code. */
export { GuestsController as GuestController };
