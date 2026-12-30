import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";

import type { BookingFieldIssue } from "./booking-creation.models";

/** HTTP 400 for malformed booking input or an invalid stay boundary. */
export class BookingValidationError extends BadRequestException {
  readonly code = "BOOKING_INVALID";
  readonly issues: readonly BookingFieldIssue[];

  constructor(issues: readonly BookingFieldIssue[]) {
    super({
      statusCode: 400,
      code: "BOOKING_INVALID",
      message: "Check the highlighted fields and try again.",
      issues,
    });
    this.name = "BookingValidationError";
    this.issues = Object.freeze([...issues]);
  }
}

/** HTTP 404 when the selected Guest does not exist. */
export class BookingGuestNotFoundError extends NotFoundException {
  readonly code = "GUEST_NOT_FOUND";

  constructor() {
    super({ statusCode: 404, code: "GUEST_NOT_FOUND", message: "The guest could not be found." });
    this.name = "BookingGuestNotFoundError";
  }
}

/** HTTP 409 when an inactive Guest is selected for a new Booking. */
export class BookingGuestInactiveError extends ConflictException {
  readonly code = "GUEST_INACTIVE";

  constructor() {
    super({ statusCode: 409, code: "GUEST_INACTIVE", message: "The selected guest is inactive." });
    this.name = "BookingGuestInactiveError";
  }
}

/** HTTP 404 when the selected Room does not exist. */
export class BookingRoomNotFoundError extends NotFoundException {
  readonly code = "ROOM_NOT_FOUND";

  constructor() {
    super({ statusCode: 404, code: "ROOM_NOT_FOUND", message: "The room could not be found." });
    this.name = "BookingRoomNotFoundError";
  }
}

/** HTTP 409 when an inactive Room is selected for a new Booking. */
export class BookingRoomInactiveError extends ConflictException {
  readonly code = "ROOM_INACTIVE";

  constructor() {
    super({ statusCode: 409, code: "ROOM_INACTIVE", message: "The selected room is inactive." });
    this.name = "BookingRoomInactiveError";
  }
}

/** HTTP 404 when the selected Cancellation_Policy does not exist. */
export class BookingCancellationPolicyNotFoundError extends NotFoundException {
  readonly code = "CANCELLATION_POLICY_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "CANCELLATION_POLICY_NOT_FOUND",
      message: "The cancellation policy could not be found.",
    });
    this.name = "BookingCancellationPolicyNotFoundError";
  }
}

/** HTTP 409 when an inactive Cancellation_Policy is selected. */
export class BookingCancellationPolicyInactiveError extends ConflictException {
  readonly code = "CANCELLATION_POLICY_INACTIVE";

  constructor() {
    super({
      statusCode: 409,
      code: "CANCELLATION_POLICY_INACTIVE",
      message: "The selected cancellation policy is inactive.",
    });
    this.name = "BookingCancellationPolicyInactiveError";
  }
}

/** HTTP 409 when the Room is already occupied for an overlapping Night. */
export class BookingInventoryConflictError extends ConflictException {
  readonly code = "BOOKING_INVENTORY_CONFLICT";

  constructor() {
    super({
      statusCode: 409,
      code: "BOOKING_INVENTORY_CONFLICT",
      message: "The room is not available for the selected dates.",
    });
    this.name = "BookingInventoryConflictError";
  }
}
