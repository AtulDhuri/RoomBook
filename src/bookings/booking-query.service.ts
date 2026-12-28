import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import { CancellationPolicy } from "../cancellation-policies/cancellation-policy.entity";
import { Guest } from "../guests/guest.entity";
import { Room } from "../rooms/room.entity";
import { isCanonicalDate, isRoomUuid } from "../rooms/room-validation";
import { BookingNightlyRate } from "./booking-nightly-rate.entity";
import { BOOKING_STATUSES, Booking, BookingStatus } from "./booking.entity";

export interface BookingListFilters {
  readonly arrivalDate?: string;
  readonly status?: BookingStatus;
  readonly reference?: string;
}

export interface BookingFormOptions {
  readonly guests: readonly Guest[];
  readonly rooms: readonly Room[];
  readonly cancellationPolicies: readonly CancellationPolicy[];
}

/** A Booking with its related records and immutable Night snapshots. */
export type BookingWithDetails = Booking & {
  readonly nightlyRates: readonly BookingNightlyRate[];
  readonly snapshots: readonly BookingNightlyRate[];
};

/** HTTP 400 when a direct query-service caller supplies a malformed id. */
export class BookingQueryValidationError extends BadRequestException {
  readonly code = "BOOKING_INVALID";

  constructor(field: string, rule: string) {
    super({
      statusCode: 400,
      code: "BOOKING_INVALID",
      message: "Check the booking request and try again.",
      issues: [{ field, rule }],
    });
    this.name = "BookingQueryValidationError";
  }
}

/** HTTP 404 when a Booking does not exist. */
export class BookingNotFoundError extends NotFoundException {
  readonly code = "BOOKING_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "BOOKING_NOT_FOUND",
      message: "The booking could not be found.",
    });
    this.name = "BookingNotFoundError";
  }
}

function resolveBookingId(value: unknown): string {
  if (!isRoomUuid(value)) {
    throw new BookingQueryValidationError(
      "id",
      "must be a valid booking identifier",
    );
  }

  return value.toLowerCase();
}

function validateListFilters(filters: BookingListFilters): void {
  if (
    filters.arrivalDate !== undefined &&
    !isCanonicalDate(filters.arrivalDate)
  ) {
    throw new BookingQueryValidationError(
      "arrivalDate",
      "must be a real calendar date in YYYY-MM-DD form",
    );
  }

  if (
    filters.status !== undefined &&
    !(BOOKING_STATUSES as readonly string[]).includes(filters.status)
  ) {
    throw new BookingQueryValidationError(
      "status",
      `must be one of ${BOOKING_STATUSES.join(", ")}`,
    );
  }

  if (filters.reference !== undefined) {
    if (typeof filters.reference !== "string") {
      throw new BookingQueryValidationError(
        "reference",
        "must be a booking reference of at most 24 characters",
      );
    }

    if ([...filters.reference.trim()].length > 24) {
      throw new BookingQueryValidationError(
        "reference",
        "must be a booking reference of at most 24 characters",
      );
    }
  }
}

/**
 * Read-only Booking queries for both staff roles.
 *
 * List filters use bound TypeORM parameters and never interpolate request
 * values into SQL. Detail reads load the Guest, Room, policy, and Night
 * snapshots needed by the Booking page. Form-option reads expose only
 * active records to new advance and walk-in Bookings.
 */
@Injectable()
export class BookingQueryService {
  constructor(
    @InjectRepository(Booking)
    private readonly bookings: Repository<Booking>,
    @InjectRepository(BookingNightlyRate)
    private readonly nightlyRates: Repository<BookingNightlyRate>,
    @InjectRepository(Guest)
    private readonly guests: Repository<Guest>,
    @InjectRepository(Room)
    private readonly rooms: Repository<Room>,
    @InjectRepository(CancellationPolicy)
    private readonly cancellationPolicies: Repository<CancellationPolicy>,
  ) {}

  async listBookings(
    filters: BookingListFilters = {},
  ): Promise<Booking[]> {
    validateListFilters(filters);

    const query = this.bookings
      .createQueryBuilder("booking")
      .leftJoinAndSelect("booking.guest", "guest")
      .leftJoinAndSelect("booking.room", "room")
      .orderBy("booking.arrivalDate", "ASC")
      .addOrderBy("booking.bookingReference", "ASC")
      .addOrderBy("booking.id", "ASC");

    if (filters.arrivalDate !== undefined) {
      query.andWhere("booking.arrivalDate = :arrivalDate", {
        arrivalDate: filters.arrivalDate,
      });
    }

    if (filters.status !== undefined) {
      query.andWhere("booking.status = :status", {
        status: filters.status,
      });
    }

    if (
      filters.reference !== undefined &&
      filters.reference.trim().length > 0
    ) {
      query.andWhere("booking.bookingReference = :reference", {
        reference: filters.reference.trim(),
      });
    }

    return query.getMany();
  }

  async getBooking(bookingId: string): Promise<BookingWithDetails> {
    const id = resolveBookingId(bookingId);
    const booking = await this.bookings.findOne({
      where: { id },
      relations: ["guest", "room", "cancellationPolicy"],
    });

    if (booking === null) {
      throw new BookingNotFoundError();
    }

    const nightlyRates = await this.nightlyRates.find({
      where: { bookingId: id },
      order: { stayDate: "ASC" },
    });

    return Object.assign(booking, {
      nightlyRates,
      snapshots: nightlyRates,
    });
  }

  async getActiveGuests(): Promise<Guest[]> {
    return this.guests.find({
      where: { isActive: true },
      order: { fullName: "ASC", id: "ASC" },
    });
  }

  async getActiveRooms(): Promise<Room[]> {
    return this.rooms.find({
      where: { isActive: true },
      order: { roomNumber: "ASC", id: "ASC" },
    });
  }

  async getActiveCancellationPolicies(): Promise<CancellationPolicy[]> {
    return this.cancellationPolicies.find({
      where: { isActive: true },
      order: { isDefault: "DESC", name: "ASC", id: "ASC" },
    });
  }

  async getBookingFormOptions(): Promise<BookingFormOptions> {
    const [guests, rooms, cancellationPolicies] = await Promise.all([
      this.getActiveGuests(),
      this.getActiveRooms(),
      this.getActiveCancellationPolicies(),
    ]);

    return Object.freeze({ guests, rooms, cancellationPolicies });
  }

  /** Convenience aliases matching the other Phase 2 service surfaces. */
  async list(filters: BookingListFilters = {}): Promise<Booking[]> {
    return this.listBookings(filters);
  }

  async get(bookingId: string): Promise<BookingWithDetails> {
    return this.getBooking(bookingId);
  }

  async getBookingDetails(bookingId: string): Promise<BookingWithDetails> {
    return this.getBooking(bookingId);
  }

  async getBookingWithDetails(
    bookingId: string,
  ): Promise<BookingWithDetails> {
    return this.getBooking(bookingId);
  }

  async getFormOptions(): Promise<BookingFormOptions> {
    return this.getBookingFormOptions();
  }

  async listActiveGuests(): Promise<Guest[]> {
    return this.getActiveGuests();
  }

  async listActiveRooms(): Promise<Room[]> {
    return this.getActiveRooms();
  }

  async listActiveCancellationPolicies(): Promise<CancellationPolicy[]> {
    return this.getActiveCancellationPolicies();
  }
}

export { BookingQueryService as BookingQueriesService };