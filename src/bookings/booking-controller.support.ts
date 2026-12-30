import type { Request, Response } from "express";

import { actorContextForRequest, requireAuthenticatedStaffAccountId } from "../auth/request-context";
import { formatMinorUnits, parseExactMoney } from "../common/money/exact-money";
import { parseTaxRule, stayTax } from "../billing/tax";
import { CancellationPolicy } from "../cancellation-policies/cancellation-policy.entity";
import { BookingFormOptions, BookingQueryService, BookingWithDetails } from "./booking-query.service";
import { BookingActorContext } from "./booking.service";
import { CancellationValidationError } from "./cancellation.service";
import { ModificationRequestValidationError } from "./modification.dto";
import { StayRequestValidationError } from "./stay.dto";
import { BOOKING_BASE_PATH } from "./booking-http.constants";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function hasQueryValues(query: unknown): boolean {
  if (!isRecord(query)) {
    return false;
  }
  return Object.getOwnPropertyNames(query).length > 0 || Object.getOwnPropertySymbols(query).length > 0;
}

export function defaultPolicyId(policies: readonly CancellationPolicy[]): string {
  return policies.find((policy) => policy.isDefault === true)?.id ?? policies[0]?.id ?? "";
}

export function includedTax(booking: BookingWithDetails) {
  const rule = parseTaxRule(booking.taxRule);
  if (rule === null) {
    return null;
  }
  const nightlyAmounts = (booking.nightlyRates ?? []).map(
    (night) => parseExactMoney(night.nightlyRate)?.minorUnits ?? 0,
  );
  const { tax } = stayTax(nightlyAmounts, rule);
  return { name: rule.name, amount: formatMinorUnits(tax) };
}

export async function getBooking(queries: BookingQueryService, bookingId: string): Promise<BookingWithDetails> {
  if (typeof queries.getBooking === "function") {
    return queries.getBooking(bookingId);
  }
  return queries.get(bookingId);
}

export async function getFormOptions(queries: BookingQueryService): Promise<BookingFormOptions> {
  if (typeof queries.getBookingFormOptions === "function") {
    return queries.getBookingFormOptions();
  }
  if (typeof queries.getFormOptions === "function") {
    return queries.getFormOptions();
  }
  const [guests, rooms, cancellationPolicies] = await Promise.all([
    queries.getActiveGuests(),
    queries.getActiveRooms(),
    queries.getActiveCancellationPolicies(),
  ]);
  return { guests, rooms, cancellationPolicies };
}

export function redirectToBooking(response: Response, bookingId: string): void {
  response.redirect(303, `${BOOKING_BASE_PATH}/${bookingId}`);
}

function requiredActor(
  request: Request,
  createError: () => StayRequestValidationError | CancellationValidationError | ModificationRequestValidationError,
): BookingActorContext {
  const actorStaffAccountId = requireAuthenticatedStaffAccountId(request, createError);
  return actorContextForRequest(request, actorStaffAccountId);
}

export function stayActorContext(request: Request): BookingActorContext {
  return requiredActor(
    request,
    () => new StayRequestValidationError([{ field: "actor", rule: "An authenticated staff account is required." }]),
  );
}

export function cancellationActorContext(request: Request): BookingActorContext {
  return requiredActor(
    request,
    () => new CancellationValidationError([{ field: "actor", rule: "An authenticated staff account is required." }]),
  );
}

export function modificationActorContext(request: Request): BookingActorContext {
  return requiredActor(
    request,
    () =>
      new ModificationRequestValidationError([{ field: "actor", rule: "An authenticated staff account is required." }]),
  );
}
