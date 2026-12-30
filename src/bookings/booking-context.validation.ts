import { canonicalizeSourceIp } from "../auth/login-rate-limit.service";
import { BookingValidationError } from "./booking-creation.errors";
import type { BookingActorContext, ResolvedActor } from "./booking-creation.models";

const MAX_SOURCE_IP_LENGTH = 45;
const MAX_ACTOR_LOGIN_LENGTH = 254;
const UNKNOWN_SOURCE_IP = "unknown";

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function resolveActor(context: BookingActorContext): ResolvedActor {
  const staffAccountId = isNonEmptyString(context?.actorStaffAccountId)
    ? context.actorStaffAccountId.trim().toLowerCase()
    : "";
  const loginIdentifier = isNonEmptyString(context?.actorLoginIdentifier)
    ? context.actorLoginIdentifier.trim().slice(0, MAX_ACTOR_LOGIN_LENGTH)
    : null;

  if (staffAccountId.length === 0 || staffAccountId.length > 36) {
    throw new BookingValidationError([{ field: "actor", rule: "an authenticated staff account is required" }]);
  }

  return { staffAccountId, loginIdentifier };
}

export function resolveSourceIp(context: BookingActorContext): string {
  const supplied = typeof context?.sourceIp === "string" ? context.sourceIp : "";
  const canonical = canonicalizeSourceIp(supplied);

  return canonical.length === 0 ? UNKNOWN_SOURCE_IP : canonical.slice(0, MAX_SOURCE_IP_LENGTH);
}
