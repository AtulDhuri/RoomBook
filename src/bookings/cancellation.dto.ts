import { isRoomUuid } from "../rooms/room-validation";
import { CancellationValidationError } from "./cancellation.service";

export interface CancellationRequestIssue {
  readonly field: string;
  readonly rule: string;
}

/** The only value that counts as an explicit confirmation. */
export const CANCELLATION_CONFIRM_VALUE = "yes";

const BOOKING_ID_RULE = "Choose a valid booking.";
const UNKNOWN_FIELD_RULE =
  "Remove fields that are not part of this form and try again.";
const CONFIRM_RULE = "Confirm the action to continue.";

/**
 * Cancellation and no-show forms submit only the CSRF token and the explicit
 * confirmation. No charge, status, date, or actor value is accepted.
 */
const CANCELLATION_FORM_FIELDS = new Set(["_csrf", "confirm"]);

export interface CancellationConfirmationDto {
  readonly confirm: typeof CANCELLATION_CONFIRM_VALUE;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Rejects a malformed Booking route identifier before any lookup. */
export function parseCancellationBookingId(value: unknown): string {
  if (!isRoomUuid(value)) {
    throw new CancellationValidationError([
      { field: "id", rule: BOOKING_ID_RULE },
    ]);
  }

  return value.toLowerCase();
}

/**
 * Strict allowlist parse shared by the cancellation and no-show forms:
 * unknown fields are rejected and `confirm` must equal `yes` exactly.
 */
export function parseCancellationConfirmation(
  body: unknown,
): CancellationConfirmationDto {
  if (!isRecord(body)) {
    throw new CancellationValidationError([
      { field: "form", rule: "Submit the form again." },
    ]);
  }

  const issues: CancellationRequestIssue[] = [];
  const hasUnknown =
    Object.getOwnPropertyNames(body).some(
      (key) => !CANCELLATION_FORM_FIELDS.has(key),
    ) || Object.getOwnPropertySymbols(body).length > 0;

  if (hasUnknown) {
    issues.push({ field: "form", rule: UNKNOWN_FIELD_RULE });
  }

  const confirm = Object.prototype.hasOwnProperty.call(body, "confirm")
    ? body.confirm
    : undefined;

  if (confirm !== CANCELLATION_CONFIRM_VALUE) {
    issues.push({ field: "confirm", rule: CONFIRM_RULE });
  }

  if (issues.length > 0) {
    throw new CancellationValidationError(issues);
  }

  return { confirm: CANCELLATION_CONFIRM_VALUE };
}

export const parseCancelAction = parseCancellationConfirmation;
export const parseNoShowAction = parseCancellationConfirmation;
