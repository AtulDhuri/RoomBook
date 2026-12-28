import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Render,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";

import { CsrfProtected } from "../auth/csrf.guard";
import { CsrfService } from "../auth/csrf.service";
import { navigationForSession } from "../auth/navigation-policy";
import { Roles } from "../auth/permissions";
import { getRequestSession } from "../auth/session.middleware";
import { getRequestId } from "../common/http/request-id";
import { DEFAULT_PRODUCT_NAME } from "../common/views/handlebars-view";
import { NavigationItem } from "../common/views/view-models";
import { StaffRole } from "../staff/staff-account.entity";
import { BookingQueryService, BookingWithDetails } from "./booking-query.service";
import {
  FoodNoteRequestValidationError,
  parseCreateFoodNoteDto,
  parseDeleteFoodNoteDto,
  parseFoodNoteBookingId,
  parseFoodNoteId,
  parseUpdateFoodNoteDto,
} from "./food-note.dto";
import {
  FoodNoteActorContext,
  FoodNoteService,
  FoodNoteView,
  isFoodNoteWritableStatus,
} from "./food-note.service";

/**
 * Booking-scoped Food_Order_Note routes. Every route allows Admin and Staff,
 * and every POST requires a valid CSRF token.
 *
 * Food notes are free text for kitchen and front-desk staff. There are no
 * ordering, menu, price, quantity, tax, charge, invoice, or Payment routes.
 */
export const FOOD_NOTE_BOOKING_ROUTE = "bookings";
export const FOOD_NOTE_BASE_PATH = `/${FOOD_NOTE_BOOKING_ROUTE}`;

export const FOOD_NOTE_VIEWS = Object.freeze({
  list: "bookings/food-notes",
} as const);

interface FoodNoteLayoutModel {
  readonly productName: string;
  readonly displayName: string;
  readonly role: StaffRole;
  readonly navigation: NavigationItem[];
  readonly csrfToken?: string;
}

/** One note with the form targets used to edit or remove it. */
export interface FoodNoteRow extends FoodNoteView {
  readonly editAction: string;
  readonly deleteAction: string;
}

export interface FoodNotesPageModel extends FoodNoteLayoutModel {
  readonly pageTitle: string;
  readonly booking: BookingWithDetails;
  readonly notes: readonly FoodNoteRow[];
  /** True only for `confirmed` and `checked_in` Bookings. */
  readonly canEdit: boolean;
  readonly createAction: string;
  readonly backHref: string;
  /** First and last dates a note may name: arrival through night before departure. */
  readonly stayFirstDate: string;
  readonly stayLastDate: string;
  readonly form: {
    readonly noteText: string;
    readonly serviceDate: string;
  };
}

/** The calendar day before a canonical `YYYY-MM-DD` date. */
function previousDay(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day - 1))
    .toISOString()
    .slice(0, 10);
}

@Controller(FOOD_NOTE_BOOKING_ROUTE)
export class FoodNotesController {
  constructor(
    private readonly foodNotes: FoodNoteService,
    private readonly bookings: BookingQueryService,
    private readonly csrf: CsrfService,
  ) {}

  @Get("/:id/food-notes")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(FOOD_NOTE_VIEWS.list)
  async list(
    @Param("id") rawId: string,
    @Req() request: Request,
  ): Promise<FoodNotesPageModel> {
    const bookingId = parseFoodNoteBookingId(rawId);
    const booking = await this.bookings.getBooking(bookingId);
    const notes = await this.foodNotes.list(booking.id);
    const base = `${FOOD_NOTE_BASE_PATH}/${booking.id}/food-notes`;

    return {
      ...this.layoutModel(request, base),
      pageTitle: "Food notes",
      booking,
      notes: notes.map((note) => ({
        ...note,
        editAction: `${base}/${note.id}`,
        deleteAction: `${base}/${note.id}/delete`,
      })),
      canEdit: isFoodNoteWritableStatus(booking.status),
      createAction: base,
      backHref: `${FOOD_NOTE_BASE_PATH}/${booking.id}`,
      stayFirstDate: booking.arrivalDate,
      stayLastDate: previousDay(booking.departureDate),
      form: { noteText: "", serviceDate: "" },
    };
  }

  @Post("/:id/food-notes")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async create(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    await this.withoutEchoedNoteText(request, async () => {
      const bookingId = parseFoodNoteBookingId(rawId);
      const dto = parseCreateFoodNoteDto(body);
      const note = await this.foodNotes.create(
        bookingId,
        { noteText: dto.noteText, serviceDate: dto.serviceDate },
        this.actorContext(request),
      );

      response.redirect(303, this.listPath(note.bookingId));
    });
  }

  @Post("/:id/food-notes/:noteId")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async update(
    @Param("id") rawId: string,
    @Param("noteId") rawNoteId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    await this.withoutEchoedNoteText(request, async () => {
      const bookingId = parseFoodNoteBookingId(rawId);
      const noteId = parseFoodNoteId(rawNoteId);
      const dto = parseUpdateFoodNoteDto(body);
      const note = await this.foodNotes.update(
        bookingId,
        noteId,
        {
          ...(dto.noteText !== undefined ? { noteText: dto.noteText } : {}),
          ...(dto.serviceDate !== undefined
            ? { serviceDate: dto.serviceDate }
            : {}),
        },
        this.actorContext(request),
      );

      response.redirect(303, this.listPath(note.bookingId));
    });
  }

  @Post("/:id/food-notes/:noteId/delete")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @CsrfProtected()
  async remove(
    @Param("id") rawId: string,
    @Param("noteId") rawNoteId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    await this.withoutEchoedNoteText(request, async () => {
      const bookingId = parseFoodNoteBookingId(rawId);
      const noteId = parseFoodNoteId(rawNoteId);
      parseDeleteFoodNoteDto(body);
      const note = await this.foodNotes.remove(
        bookingId,
        noteId,
        this.actorContext(request),
      );

      response.redirect(303, this.listPath(note.bookingId));
    });
  }

  private listPath(bookingId: string): string {
    return `${FOOD_NOTE_BASE_PATH}/${bookingId}/food-notes`;
  }

  /**
   * The shared error boundary re-displays safe submitted form values on
   * 400 and 409 pages. Food_Order_Note text must never appear in error
   * output, so the submitted text is removed from the request body before
   * any failure leaves this controller.
   */
  private async withoutEchoedNoteText(
    request: Request,
    operation: () => Promise<void>,
  ): Promise<void> {
    try {
      await operation();
    } catch (error) {
      const body: unknown = request.body;

      if (typeof body === "object" && body !== null) {
        delete (body as Record<string, unknown>).noteText;
      }

      throw error;
    }
  }

  /** Writes require an actor from the resolved session. */
  private actorContext(request: Request): FoodNoteActorContext {
    const session = getRequestSession(request);

    if (
      session === null ||
      typeof session.staffAccountId !== "string" ||
      session.staffAccountId.trim().length === 0
    ) {
      throw new FoodNoteRequestValidationError([
        {
          field: "actor",
          rule: "An authenticated staff account is required.",
        },
      ]);
    }

    return {
      actorStaffAccountId: session.staffAccountId,
      actorLoginIdentifier: null,
      sourceIp: request.ip ?? request.socket?.remoteAddress ?? "unknown",
      requestId: getRequestId(request),
    };
  }

  private layoutModel(
    request: Request,
    currentPath: string,
  ): FoodNoteLayoutModel {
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
}

export { FoodNotesController as FoodNoteController };
