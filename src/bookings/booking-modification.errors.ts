import { ConflictException, NotFoundException } from "@nestjs/common";

export class BookingModificationNotFoundError extends NotFoundException {
  readonly code = "BOOKING_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "BOOKING_NOT_FOUND",
      message: "The booking could not be found.",
    });
    this.name = "BookingModificationNotFoundError";
  }
}

export class BookingModificationConflictError extends ConflictException {
  readonly code: string;

  constructor(code: string, message: string) {
    super({ statusCode: 409, code, message });
    this.name = "BookingModificationConflictError";
    this.code = code;
  }
}
