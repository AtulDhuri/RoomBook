import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, Repository } from "typeorm";

import { AuditAction, AuditService } from "../audit/audit.service";
import { AuditOutcome } from "../audit/audit-event.entity";
import { canonicalizeSourceIp } from "../auth/login-rate-limit.service";
import { PropertySettingsService } from "../property/property-settings.service";
import { SERVER_CLOCK, ServerClock } from "../property/server-clock";
import { Room } from "../rooms/room.entity";
import { isRoomUuid } from "../rooms/room-validation";
import { Booking, BookingStatus } from "./booking.entity";
import type { BookingActorContext } from "./booking.service";
import { InventoryLockService } from "./inventory-lock.service";

const MAX_SOURCE_IP_LENGTH = 45;
const MAX_ACTOR_LOGIN_LENGTH = 254;
const UNKNOWN_SOURCE_IP = "unknown";
const TERMINAL_BOOKING_STATUSES: readonly BookingStatus[] = [
  "checked_out",
  "cancelled",
  "no_show",
];

/** HTTP 400 for a malformed stay-transition request. */
export class StayValidationError extends BadRequestException {
  readonly code = "STAY_INVALID";

  constructor(issues: readonly { field: string; rule: string }[]) {
    super({
      statusCode: 400,
      code: "STAY_INVALID",
      message: "Check the stay request and try again.",
      issues,
    });
    this.name = "StayValidationError";
  }
}

/** HTTP 404 when the Booking does not exist. */
export class StayBookingNotFoundError extends NotFoundException {
  readonly code = "BOOKING_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "BOOKING_NOT_FOUND",
      message: "The booking could not be found.",
    });
    this.name = "StayBookingNotFoundError";
  }
}

/** HTTP 409 when a stay transition is not allowed in the current state. */
export class StayTransitionConflictError extends ConflictException {
  readonly code: string;

  constructor(code: string, message: string) {
    super({ statusCode: 409, code, message });
    this.name = "StayTransitionConflictError";
    this.code = code;
  }
}

interface ResolvedStayActor {
  readonly staffAccountId: string;
  readonly loginIdentifier: string | null;
}

function resolveActor(context: BookingActorContext): ResolvedStayActor {
  const staffAccountId =
    typeof context?.actorStaffAccountId === "string"
      ? context.actorStaffAccountId.trim().toLowerCase()
      : "";
  const loginIdentifier =
    typeof context?.actorLoginIdentifier === "string" &&
    context.actorLoginIdentifier.trim().length > 0
      ? context.actorLoginIdentifier
          .trim()
          .slice(0, MAX_ACTOR_LOGIN_LENGTH)
      : null;

  if (staffAccountId.length === 0 || staffAccountId.length > 36) {
    throw new StayValidationError([
      { field: "actor", rule: "an authenticated staff account is required" },
    ]);
  }

  return { staffAccountId, loginIdentifier };
}

function resolveSourceIp(context: BookingActorContext): string {
  const supplied =
    typeof context?.sourceIp === "string" ? context.sourceIp : "";
  const canonical = canonicalizeSourceIp(supplied);

  return canonical.length === 0
    ? UNKNOWN_SOURCE_IP
    : canonical.slice(0, MAX_SOURCE_IP_LENGTH);
}

function requireBookingId(value: unknown): string {
  if (!isRoomUuid(value)) {
    throw new StayValidationError([
      { field: "bookingId", rule: "must be a valid identifier" },
    ]);
  }

  return value.toLowerCase();
}

function assertNotTerminal(status: BookingStatus): void {
  if (TERMINAL_BOOKING_STATUSES.includes(status)) {
    throw new StayTransitionConflictError(
      "STAY_TERMINAL_STATUS",
      "This booking is closed and no longer permits stay transitions.",
    );
  }
}

/**
 * Controlled stay transitions for one Booking.
 *
 * InventoryLockService owns each transaction and locks the Room row before
 * the Booking row. Every read and write uses the supplied transactional
 * EntityManager. Eligibility uses the server-derived Business_Date, and the
 * server clock supplies the persisted UTC timestamps. Inventory occupancy is
 * derived from Booking_Status, so a successful check-out releases the Room
 * without a separate occupancy table. Rejected transitions throw before any
 * mutation and leave the Booking unchanged.
 */
@Injectable()
export class StayService {
  constructor(
    @InjectRepository(Booking)
    private readonly bookings: Repository<Booking>,
    private readonly inventoryLocks: InventoryLockService,
    private readonly propertySettings: PropertySettingsService,
    private readonly audit: AuditService,
    @Inject(SERVER_CLOCK)
    private readonly serverClock: ServerClock,
  ) {}

  async checkIn(
    bookingId: string,
    actorContext: BookingActorContext,
  ): Promise<Booking> {
    const id = requireBookingId(bookingId);
    const actor = resolveActor(actorContext);
    const sourceIp = resolveSourceIp(actorContext);
    const now = this.serverClock.now();
    const businessDate = await this.propertySettings.getBusinessDate();
    const roomId = await this.findRoomId(id);

    return this.inventoryLocks.runWithInventoryLocks(
      [roomId],
      id,
      async (manager) => {
        const booking = await this.loadLockedBooking(manager, id, roomId);
        assertNotTerminal(booking.status);

        if (booking.status !== "confirmed") {
          throw new StayTransitionConflictError(
            "STAY_CHECK_IN_STATUS_INVALID",
            "Check-in is only allowed for a confirmed booking.",
          );
        }

        const room = await manager.findOne(Room, {
          where: { id: booking.roomId },
        });

        if (room === null) {
          throw new StayBookingNotFoundError();
        }
        if (room.isActive !== true) {
          throw new StayTransitionConflictError(
            "STAY_ROOM_INACTIVE",
            "The room is inactive, so check-in is not allowed.",
          );
        }
        if (
          businessDate < booking.arrivalDate ||
          businessDate >= booking.departureDate
        ) {
          throw new StayTransitionConflictError(
            "STAY_CHECK_IN_DATE_INVALID",
            "Check-in is only allowed on or after the arrival date and before the departure date.",
          );
        }

        const occupied = await manager.count(Booking, {
          where: { roomId: booking.roomId, status: "checked_in" },
        });
        if (occupied > 0) {
          throw new StayTransitionConflictError(
            "STAY_ROOM_OCCUPIED",
            "The last guest has not checked out of this room. Check them out first.",
          );
        }

        const previousStatus = booking.status;
        booking.status = "checked_in";
        booking.checkedInAt = new Date(now.getTime());
        booking.updatedByStaffAccountId = actor.staffAccountId;
        booking.updatedAt = new Date(now.getTime());
        await manager.save(booking);

        await this.audit.record(
          {
            action: AuditAction.BookingCheckedIn,
            outcome: AuditOutcome.Success,
            sourceIp,
            actorStaffAccountId: actor.staffAccountId,
            actorLoginIdentifier: actor.loginIdentifier,
            occurredAt: now,
            metadata: {
              bookingId: booking.id,
              bookingReference: booking.bookingReference,
              guestId: booking.guestId,
              roomId: booking.roomId,
              changedFields: ["status"],
              previousBookingStatus: previousStatus,
              newBookingStatus: "checked_in",
            },
          },
          manager,
        );

        return booking;
      },
    );
  }

  async checkOut(
    bookingId: string,
    actorContext: BookingActorContext,
  ): Promise<Booking> {
    const id = requireBookingId(bookingId);
    const actor = resolveActor(actorContext);
    const sourceIp = resolveSourceIp(actorContext);
    const now = this.serverClock.now();
    const businessDate = await this.propertySettings.getBusinessDate();
    const roomId = await this.findRoomId(id);

    return this.inventoryLocks.runWithInventoryLocks(
      [roomId],
      id,
      async (manager) => {
        const booking = await this.loadLockedBooking(manager, id, roomId);
        assertNotTerminal(booking.status);

        if (booking.status !== "checked_in") {
          throw new StayTransitionConflictError(
            "STAY_CHECK_OUT_STATUS_INVALID",
            "Normal check-out is only allowed for a checked-in booking.",
          );
        }

        if (businessDate < booking.departureDate) {
          throw new StayTransitionConflictError(
            "STAY_EARLY_CHECK_OUT_REQUIRED",
            "Normal check-out is only allowed on the scheduled departure date. An earlier departure requires the early check-out operation.",
          );
        }
        if (businessDate > booking.departureDate) {
          throw new StayTransitionConflictError(
            "STAY_EXTENSION_REQUIRED",
            "Normal check-out is only allowed on the scheduled departure date. A later departure requires an extension.",
          );
        }

        const previousStatus = booking.status;
        booking.status = "checked_out";
        booking.checkedOutAt = new Date(now.getTime());
        booking.updatedByStaffAccountId = actor.staffAccountId;
        booking.updatedAt = new Date(now.getTime());
        await manager.save(booking);

        await this.audit.record(
          {
            action: AuditAction.BookingCheckedOut,
            outcome: AuditOutcome.Success,
            sourceIp,
            actorStaffAccountId: actor.staffAccountId,
            actorLoginIdentifier: actor.loginIdentifier,
            occurredAt: now,
            metadata: {
              bookingId: booking.id,
              bookingReference: booking.bookingReference,
              guestId: booking.guestId,
              roomId: booking.roomId,
              changedFields: ["status"],
              previousBookingStatus: previousStatus,
              newBookingStatus: "checked_out",
            },
          },
          manager,
        );

        return booking;
      },
    );
  }

  private async findRoomId(bookingId: string): Promise<string> {
    const booking = await this.bookings.findOne({
      where: { id: bookingId },
      select: { id: true, roomId: true },
    });

    if (booking === null) {
      throw new StayBookingNotFoundError();
    }

    return booking.roomId;
  }

  /**
   * The coordinator already holds the Booking row lock. This read uses the
   * same transaction and verifies the Room lock target still matches, so a
   * concurrent Room change cannot be processed under the wrong lock.
   */
  private async loadLockedBooking(
    manager: EntityManager,
    bookingId: string,
    lockedRoomId: string,
  ): Promise<Booking> {
    const booking = await manager.findOne(Booking, {
      where: { id: bookingId },
    });

    if (booking === null) {
      throw new StayBookingNotFoundError();
    }
    if (booking.roomId !== lockedRoomId) {
      throw new StayTransitionConflictError(
        "STAY_BOOKING_CHANGED",
        "The booking changed while the stay transition was being processed. Try again.",
      );
    }

    return booking;
  }
}

export { StayService as StayTransitionService };