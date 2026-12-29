import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource, EntityManager } from "typeorm";

import {
  DEADLOCK_ATTEMPTS,
  deadlockBackoff,
  isDeadlockError,
} from "../database/transaction-retry";

import { Room } from "../rooms/room.entity";
import { isRoomUuid } from "../rooms/room-validation";
import { Booking } from "./booking.entity";

/** Upper bound on complete transaction attempts after deadlocks. */
export const INVENTORY_LOCK_ATTEMPTS = DEADLOCK_ATTEMPTS;

/**
 * A lock-wait timeout has already blocked for innodb_lock_wait_timeout, so it
 * gets one retry only.
 */
export const INVENTORY_LOCK_WAIT_ATTEMPTS = 2;

/** HTTP 400 for malformed lock targets. */
export class InventoryLockValidationError extends BadRequestException {
  readonly code = "INVENTORY_LOCK_INVALID";

  constructor(field: string, rule: string) {
    super({
      statusCode: 400,
      code: "INVENTORY_LOCK_INVALID",
      message: "Check the inventory request and try again.",
      issues: [{ field, rule }],
    });
    this.name = "InventoryLockValidationError";
  }
}

/** HTTP 409 after repeated MySQL deadlock or lock-wait timeout failures. */
export class InventoryLockConflictError extends ConflictException {
  readonly code = "INVENTORY_LOCK_CONFLICT";

  constructor() {
    super({
      statusCode: 409,
      code: "INVENTORY_LOCK_CONFLICT",
      message: "The inventory is busy. Try the operation again.",
    });
    this.name = "InventoryLockConflictError";
  }
}

/** HTTP 404 when a Room lock target does not exist. */
export class InventoryLockRoomNotFoundError extends NotFoundException {
  readonly code = "ROOM_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "ROOM_NOT_FOUND",
      message: "The room could not be found.",
    });
    this.name = "InventoryLockRoomNotFoundError";
  }
}

/** HTTP 404 when a Booking lock target does not exist. */
export class InventoryLockBookingNotFoundError extends NotFoundException {
  readonly code = "BOOKING_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "BOOKING_NOT_FOUND",
      message: "The booking could not be found.",
    });
    this.name = "InventoryLockBookingNotFoundError";
  }
}

export type InventoryLockOperation<T> = (
  manager: EntityManager,
) => Promise<T>;

function requireUuid(value: unknown, field: string): string {
  if (!isRoomUuid(value)) {
    throw new InventoryLockValidationError(
      field,
      "must be a valid identifier",
    );
  }

  return value.toLowerCase();
}

function normalizeRoomIds(roomIds: unknown): string[] {
  if (!Array.isArray(roomIds)) {
    throw new InventoryLockValidationError(
      "roomIds",
      "must be a list of valid room identifiers",
    );
  }

  const normalized = roomIds.map((roomId) => requireUuid(roomId, "roomIds"));

  // Duplicate targets are locked once. Sorting is the single lock order used
  // by every inventory-affecting operation.
  return [...new Set(normalized)].sort();
}

function normalizeBookingId(bookingId: unknown): string | null {
  if (bookingId === undefined || bookingId === null) {
    return null;
  }

  return requireUuid(bookingId, "bookingId");
}

function isRetryableLockError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const candidate = error as {
    code?: unknown;
    errno?: unknown;
    sqlState?: unknown;
    driverError?: unknown;
  };

  if (
    candidate.code === "ER_LOCK_DEADLOCK" ||
    candidate.errno === 1213 ||
    candidate.sqlState === "40001" ||
    candidate.code === "ER_LOCK_WAIT_TIMEOUT" ||
    candidate.errno === 1205
  ) {
    return true;
  }

  return (
    candidate.driverError !== undefined &&
    candidate.driverError !== error &&
    isRetryableLockError(candidate.driverError)
  );
}

/**
 * Serializes inventory-affecting writes with one deterministic lock order.
 *
 * Every attempt runs in a fresh transaction: affected Room rows are locked
 * FOR UPDATE in ascending UUID order, then the optional Booking row is
 * locked. The caller's operation receives that transactional EntityManager
 * and must use it for every read and write; this coordinator never writes
 * business data itself. A MySQL deadlock or lock-wait timeout retries the
 * whole operation a bounded number of times. A final lock failure returns a
 * safe HTTP 409 and the failed transaction has already rolled back, so no
 * partial mutation can commit. No success is reported before the transaction
 * commits.
 *
 * The transaction runs at READ COMMITTED. Writers for one Room are serialized
 * by its row lock, so gap locks are not needed to prevent double booking, and
 * under REPEATABLE READ they made bookings of different rooms deadlock.
 */
@Injectable()
export class InventoryLockService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  async runWithInventoryLocks<T>(
    roomIds: readonly string[],
    bookingId: string | null | undefined,
    operation: InventoryLockOperation<T>,
  ): Promise<T> {
    const rooms = normalizeRoomIds(roomIds);
    const booking = normalizeBookingId(bookingId);

    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.dataSource.transaction(
          "READ COMMITTED",
          async (manager) => {
            for (const roomId of rooms) {
              await this.lockRoom(manager, roomId);
            }

            if (booking !== null) {
              await this.lockBooking(manager, booking);
            }

            return operation(manager);
          },
        );
      } catch (error) {
        if (!isRetryableLockError(error)) {
          throw error;
        }

        const limit = isDeadlockError(error)
          ? INVENTORY_LOCK_ATTEMPTS
          : INVENTORY_LOCK_WAIT_ATTEMPTS;
        if (attempt >= limit) {
          throw new InventoryLockConflictError();
        }

        await deadlockBackoff(attempt);
      }
    }
  }

  private async lockRoom(
    manager: EntityManager,
    roomId: string,
  ): Promise<void> {
    const room = await manager.findOne(Room, {
      where: { id: roomId },
      select: { id: true },
      lock: { mode: "pessimistic_write" },
    });

    if (room === null) {
      throw new InventoryLockRoomNotFoundError();
    }
  }

  private async lockBooking(
    manager: EntityManager,
    bookingId: string,
  ): Promise<void> {
    const booking = await manager.findOne(Booking, {
      where: { id: bookingId },
      select: { id: true },
      lock: { mode: "pessimistic_write" },
    });

    if (booking === null) {
      throw new InventoryLockBookingNotFoundError();
    }
  }
}