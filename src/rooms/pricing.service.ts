import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource, EntityManager } from "typeorm";

import { RoomPriceOverride } from "./room-price-override.entity";
import { Room } from "./room.entity";
import {
  isCanonicalDate,
  isRoomUuid,
  parseExactRoomRate,
} from "./room-validation";

/** HTTP 400 for a malformed Room identifier or Night date. */
export class PricingValidationError extends BadRequestException {
  readonly code = "PRICING_INVALID";

  constructor(field: string, rule: string) {
    super({
      statusCode: 400,
      code: "PRICING_INVALID",
      message: "Check the pricing request and try again.",
      issues: [{ field, rule }],
    });
    this.name = "PricingValidationError";
  }
}

/** HTTP 404 when the priced Room does not exist. */
export class PricingRoomNotFoundError extends NotFoundException {
  readonly code = "ROOM_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "ROOM_NOT_FOUND",
      message: "The room could not be found.",
    });
    this.name = "PricingRoomNotFoundError";
  }
}

function resolveRoomId(roomId: string): string {
  if (!isRoomUuid(roomId)) {
    throw new PricingValidationError(
      "roomId",
      "must be a valid room identifier",
    );
  }

  return roomId.toLowerCase();
}

function resolveNight(date: string): string {
  if (!isCanonicalDate(date)) {
    throw new PricingValidationError(
      "date",
      "must be a real calendar date in YYYY-MM-DD form",
    );
  }

  return date;
}

/**
 * Normalizes a stored DECIMAL(12,2) value without binary floating-point
 * arithmetic. A value outside the exact supported range indicates corrupt
 * persisted data and fails closed.
 */
function exactStoredRate(value: string): string {
  const stored = typeof value === "string" ? value : String(value);
  const rate = parseExactRoomRate(stored);

  if (rate === null) {
    throw new Error("A stored nightly rate is not an exact decimal value.");
  }

  return rate.normalized;
}

/**
 * Resolves the price of one Night.
 *
 * An override applies only when `start_date <= night < end_date`; otherwise
 * the Room base nightly rate applies. The Room row lock makes the lookup
 * consistent with concurrent override writes. No Booking snapshot is read
 * or written: snapshots belong to the later Booking increment.
 */
@Injectable()
export class PricingService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  async resolveNightRate(roomId: string, date: string): Promise<string> {
    const id = resolveRoomId(roomId);
    const night = resolveNight(date);

    return this.dataSource.transaction(async (manager) =>
      this.resolveLockedNightRate(manager, id, night),
    );
  }

  private async resolveLockedNightRate(
    manager: EntityManager,
    roomId: string,
    night: string,
  ): Promise<string> {
    const room = await manager.findOne(Room, {
      where: { id: roomId },
      lock: { mode: "pessimistic_write" },
    });

    if (room === null) {
      throw new PricingRoomNotFoundError();
    }

    const override = await manager
      .createQueryBuilder(RoomPriceOverride, "priceOverride")
      .where("priceOverride.roomId = :roomId", { roomId })
      .andWhere("priceOverride.startDate <= :night", { night })
      .andWhere("priceOverride.endDate > :night", { night })
      .orderBy("priceOverride.startDate", "DESC")
      .addOrderBy("priceOverride.id", "ASC")
      .limit(1)
      .getOne();

    return exactStoredRate(
      override !== null ? override.nightlyRate : room.baseNightlyRate,
    );
  }
}