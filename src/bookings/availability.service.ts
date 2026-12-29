import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource, EntityManager } from "typeorm";

import { PropertySettingsService } from "../property/property-settings.service";
import { Room } from "../rooms/room.entity";
import { isCanonicalDate } from "../rooms/room-validation";
import {
  Booking,
  INVENTORY_OCCUPYING_BOOKING_STATUSES,
} from "./booking.entity";

const MAX_STAY_NIGHTS = 366;
const MAX_OCCUPANTS = 20;
const MILLISECONDS_PER_DAY = 86_400_000;
const CANONICAL_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** HTTP 400 for malformed availability dates or occupancy. */
export class AvailabilityValidationError extends BadRequestException {
  readonly code = "AVAILABILITY_INVALID";

  constructor(field: string, rule: string) {
    super({
      statusCode: 400,
      code: "AVAILABILITY_INVALID",
      message: "Check the availability request and try again.",
      issues: [{ field, rule }],
    });
    this.name = "AvailabilityValidationError";
  }
}

/** HTTP 404 when a locked inventory Room does not exist. */
export class AvailabilityRoomNotFoundError extends NotFoundException {
  readonly code = "ROOM_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "ROOM_NOT_FOUND",
      message: "The room could not be found.",
    });
    this.name = "AvailabilityRoomNotFoundError";
  }
}

/** Safe room fields returned by the read-only availability search. */
export interface AvailableRoom {
  readonly id: string;
  readonly roomNumber: string;
  readonly roomType: string | null;
  readonly capacity: number;
  /** Exact DECIMAL(12,2) base rate; no binary floating-point conversion. */
  readonly baseNightlyRate: string;
}

export interface LockedOverlapOptions {
  /** Booking being modified, excluded from its own conflict check. */
  readonly excludeBookingId?: string;
  /** Existing writer transaction. When omitted, the helper opens one. */
  readonly manager?: EntityManager;
}

function requireCanonicalDate(value: unknown, field: string): string {
  if (!isCanonicalDate(value)) {
    throw new AvailabilityValidationError(
      field,
      "must be a real calendar date in YYYY-MM-DD form",
    );
  }

  return value;
}

function canonicalDateAsUtc(value: string): number {
  return Date.UTC(
    Number(value.slice(0, 4)),
    Number(value.slice(5, 7)) - 1,
    Number(value.slice(8, 10)),
  );
}

/**
 * Validates the shared half-open stay bounds.
 *
 * Returns the Night count. Departures on or before arrival and stays longer
 * than 366 Nights are rejected with HTTP 400.
 */
export function validateStayInterval(
  arrivalDate: unknown,
  departureDate: unknown,
): number {
  const arrival = requireCanonicalDate(arrivalDate, "arrivalDate");
  const departure = requireCanonicalDate(departureDate, "departureDate");

  if (departure <= arrival) {
    throw new AvailabilityValidationError(
      "departureDate",
      "must be after arrivalDate",
    );
  }

  const nights =
    (canonicalDateAsUtc(departure) - canonicalDateAsUtc(arrival)) /
    MILLISECONDS_PER_DAY;

  if (!Number.isSafeInteger(nights) || nights > MAX_STAY_NIGHTS) {
    throw new AvailabilityValidationError(
      "departureDate",
      "stay must not exceed 366 nights",
    );
  }

  return nights;
}

function requireOccupants(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_OCCUPANTS
  ) {
    throw new AvailabilityValidationError(
      "occupants",
      "must be a whole number from 1 through 20",
    );
  }

  return value;
}

function requireUuid(value: unknown, field: string): string {
  if (typeof value !== "string" || !CANONICAL_UUID.test(value)) {
    throw new AvailabilityValidationError(
      field,
      "must be a valid identifier",
    );
  }

  return value.toLowerCase();
}

/**
 * Read-only availability and locked writer overlap checks.
 *
 * Availability reads never lock or reserve inventory. Every writer must
 * instead use `findOverlappingBookingsForUpdate` inside its inventory
 * transaction so the Room row lock serializes overlapping creates and
 * modifications. Only `confirmed` and `checked_in` Bookings occupy
 * inventory, and the half-open predicate permits adjacent stays.
 */
@Injectable()
export class AvailabilityService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly settings: PropertySettingsService,
  ) {}

  async findAvailableRooms(
    arrivalDate: string,
    departureDate: string,
    occupants: number,
  ): Promise<AvailableRoom[]> {
    validateStayInterval(arrivalDate, departureDate);
    requireOccupants(occupants);
    const businessDate = await this.settings.getBusinessDate();

    const rooms = await this.dataSource
      .createQueryBuilder(Room, "room")
      .leftJoin(
        Booking,
        "booking",
        [
          "booking.roomId = room.id",
          "booking.status IN (:...inventoryStatuses)",
          "booking.arrivalDate < :departureDate",
          "(booking.departureDate > :arrivalDate OR (booking.status = 'checked_in' AND :arrivalDate <= :businessDate))",
        ].join(" AND "),
        {
          inventoryStatuses: [...INVENTORY_OCCUPYING_BOOKING_STATUSES],
          arrivalDate,
          departureDate,
          businessDate,
        },
      )
      .where("room.isActive = :isActive", { isActive: true })
      .andWhere("room.capacity >= :occupants", { occupants })
      .andWhere("booking.id IS NULL")
      .orderBy("room.roomNumber", "ASC")
      .addOrderBy("room.id", "ASC")
      .getMany();

    return rooms.map((room) =>
      Object.freeze({
        id: room.id,
        roomNumber: room.roomNumber,
        roomType: room.roomType,
        capacity: room.capacity,
        baseNightlyRate: room.baseNightlyRate,
      }),
    );
  }

  /**
   * Non-locking overlap read for review previews.
   *
   * Uses the same half-open predicate and inventory statuses as the locked
   * writer check but takes no lock, so it is advisory only. Every write must
   * repeat the check with `findOverlappingBookingsForUpdate`.
   */
  async findOverlappingBookings(
    roomId: string,
    arrivalDate: string,
    departureDate: string,
    options: LockedOverlapOptions = {},
  ): Promise<Booking[]> {
    const id = requireUuid(roomId, "roomId");
    validateStayInterval(arrivalDate, departureDate);
    const businessDate = await this.settings.getBusinessDate(options.manager);

    const query = (options.manager ?? this.dataSource.manager)
      .createQueryBuilder(Booking, "booking")
      .where("booking.roomId = :roomId", { roomId: id })
      .andWhere("booking.status IN (:...inventoryStatuses)", {
        inventoryStatuses: [...INVENTORY_OCCUPYING_BOOKING_STATUSES],
      })
      .andWhere("booking.arrivalDate < :departureDate", { departureDate })
      .andWhere(
        "(booking.departureDate > :arrivalDate OR (booking.status = 'checked_in' AND :arrivalDate <= :businessDate))",
        { arrivalDate, businessDate },
      )
      .orderBy("booking.arrivalDate", "ASC")
      .addOrderBy("booking.id", "ASC");

    if (options.excludeBookingId !== undefined) {
      query.andWhere("booking.id <> :excludedBookingId", {
        excludedBookingId: requireUuid(
          options.excludeBookingId,
          "excludeBookingId",
        ),
      });
    }

    return query.getMany();
  }

  /**
   * Locks one Room row FOR UPDATE and returns its conflicting Bookings.
   *
   * The caller may supply a transaction manager so the check and subsequent
   * write share one transaction. Without a manager, this method opens and
   * commits a read-only transaction around the locking read. Passing an
   * exclusion removes only the Booking being modified.
   */
  async findOverlappingBookingsForUpdate(
    roomId: string,
    arrivalDate: string,
    departureDate: string,
    options: LockedOverlapOptions = {},
  ): Promise<Booking[]> {
    const id = requireUuid(roomId, "roomId");
    validateStayInterval(arrivalDate, departureDate);

    const excludedBookingId =
      options.excludeBookingId === undefined
        ? undefined
        : requireUuid(options.excludeBookingId, "excludeBookingId");

    const businessDate = await this.settings.getBusinessDate(options.manager);

    const findConflicts = async (
      manager: EntityManager,
    ): Promise<Booking[]> => {
      const room = await manager.findOne(Room, {
        where: { id },
        lock: { mode: "pessimistic_write" },
      });

      if (room === null) {
        throw new AvailabilityRoomNotFoundError();
      }

      const query = manager
        .createQueryBuilder(Booking, "booking")
        .where("booking.roomId = :roomId", { roomId: id })
        .andWhere("booking.status IN (:...inventoryStatuses)", {
          inventoryStatuses: [...INVENTORY_OCCUPYING_BOOKING_STATUSES],
        })
        .andWhere("booking.arrivalDate < :departureDate", { departureDate })
        .andWhere(
          "(booking.departureDate > :arrivalDate OR (booking.status = 'checked_in' AND :arrivalDate <= :businessDate))",
          { arrivalDate, businessDate },
        )
        .orderBy("booking.arrivalDate", "ASC")
        .addOrderBy("booking.id", "ASC")
        .setLock("pessimistic_write");

      if (excludedBookingId !== undefined) {
        query.andWhere("booking.id <> :excludedBookingId", {
          excludedBookingId,
        });
      }

      return query.getMany();
    };

    if (options.manager !== undefined) {
      return findConflicts(options.manager);
    }

    return this.dataSource.transaction(findConflicts);
  }
}
