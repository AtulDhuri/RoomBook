import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from "@nestjs/common";
import type { Request } from "express";
import { from, mergeMap, Observable } from "rxjs";
import type { EntityManager } from "typeorm";
import { getRequestSession } from "../auth/session.middleware";
import { getRequestId } from "../common/http/request-id";
import type { Guest } from "../guests/guest.entity";
import {
  isGuestFullNameValid,
  isGuestPhoneValid,
} from "../guests/guest-validation";
import { GuestService } from "../guests/guest.service";
import {
  BookingRequestValidationError,
  parseCreateAdvanceBookingDto,
  parseCreateWalkInBookingDto,
} from "./booking.dto";
import { BookingQueryService } from "./booking-query.service";

/** Separates name and mobile number in a suggestion from the guest list. */
const SUGGESTION_SEPARATOR = " \u00b7 ";
/** Stands in for a guest who does not exist yet. */
const PLACEHOLDER_GUEST_ID = "00000000-0000-4000-8000-000000000000";

/** Saves the typed guest inside the booking transaction; returns the id. */
export type CreateInlineGuest = (manager: EntityManager) => Promise<string>;

export type InlineGuestRequest = Request & {
  createInlineGuest?: CreateInlineGuest;
};

function invalid(field: string, rule: string): BookingRequestValidationError {
  return new BookingRequestValidationError([{ field, rule }]);
}

function sameName(left: string, right: string): boolean {
  const normalize = (value: string) =>
    value.trim().replace(/\s+/g, " ").toLowerCase();
  return normalize(left) === normalize(right);
}

/** Compares the last ten digits, so "+91 98765 43210" matches "9876543210". */
function phoneKey(value: string | null | undefined): string {
  return (value ?? "").replace(/\D/g, "").slice(-10);
}

/**
 * Lets the booking forms take a typed guest name and mobile number. It turns
 * them into the `guestId` the booking handlers expect. When no active guest
 * matches, it saves nothing here: it hands the handler a step that creates the
 * guest in the booking transaction. Guards, including CSRF, run before this.
 */
@Injectable()
export class InlineGuestInterceptor implements NestInterceptor {
  constructor(
    private readonly queries: BookingQueryService,
    private readonly guests: GuestService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    return from(this.resolveGuest(request)).pipe(mergeMap(() => next.handle()));
  }

  private async resolveGuest(request: Request): Promise<void> {
    const body = request.body as Record<string, unknown> | undefined;
    if (!body || !Object.prototype.hasOwnProperty.call(body, "guestName")) {
      return;
    }
    const { guestName, guestPhone = "", guestCity = "", ...fields } = body;
    if (typeof guestName !== "string" || typeof guestPhone !== "string" || typeof guestCity !== "string") {
      throw invalid("guestName", "Enter the guest's name.");
    }

    const [name, suggestedPhone = ""] = guestName.split(SUGGESTION_SEPARATOR);
    const fullName = name.trim();
    const phone = guestPhone.trim() || suggestedPhone.trim();
    if (!isGuestFullNameValid(fullName)) {
      throw invalid("guestName", "Enter the guest's name.");
    }
    if (!isGuestPhoneValid(phone)) {
      throw invalid("guestPhone", "Enter a mobile number with 10 to 12 digits.");
    }

    // Reject other mistakes first, so they never leave a new guest behind.
    const parse = String(request.route?.path ?? "").includes("walk-in")
      ? parseCreateWalkInBookingDto
      : parseCreateAdvanceBookingDto;
    parse({ ...fields, guestId: PLACEHOLDER_GUEST_ID });

    const existingId = await this.findExisting(fullName, phone);
    if (existingId === null) {
      (request as InlineGuestRequest).createInlineGuest = (manager) =>
        this.create(fullName, phone, guestCity.trim(), request, manager);
    }
    request.body = { ...fields, guestId: existingId ?? PLACEHOLDER_GUEST_ID };
  }

  /** Returns the matching guest, or null when a new one is needed. */
  private async findExisting(
    fullName: string,
    phone: string,
  ): Promise<string | null> {
    const named = (await this.queries.getActiveGuests()).filter(
      (guest: Guest) => sameName(guest.fullName, fullName),
    );
    const matches = phone
      ? named.filter((guest) => phoneKey(guest.phone) === phoneKey(phone))
      : named;

    if (matches.length === 1 || (phone && matches.length > 1)) {
      return matches[0].id;
    }
    if (!phone) {
      throw invalid(
        "guestPhone",
        matches.length === 0
          ? "Enter a mobile number for a new guest."
          : "Several guests have this name. Enter the mobile number.",
      );
    }

    return null;
  }

  private async create(
    fullName: string,
    phone: string,
    city: string,
    request: Request,
    manager: EntityManager,
  ): Promise<string> {
    const created = await this.guests.createGuest(
      { fullName, phone, ...(city ? { address: city } : {}) },
      {
        actorStaffAccountId:
          getRequestSession(request)?.staffAccountId ?? null,
        actorLoginIdentifier: null,
        sourceIp: request.ip ?? request.socket?.remoteAddress ?? "unknown",
        requestId: getRequestId(request),
      },
      manager,
    );
    return created.id;
  }
}
