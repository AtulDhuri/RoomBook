import { randomUUID } from "node:crypto";

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectDataSource, InjectRepository } from "@nestjs/typeorm";
import { DataSource, EntityManager, In, Repository } from "typeorm";

import { AuditAction, AuditService } from "../audit/audit.service";
import { AuditOutcome } from "../audit/audit-event.entity";
import { canonicalizeSourceIp } from "../auth/login-rate-limit.service";
import {
  Booking,
  INVENTORY_OCCUPYING_BOOKING_STATUSES,
} from "../bookings/booking.entity";
import { Room } from "./room.entity";
import {
  ROOM_CAPACITY_MAX,
  ROOM_CAPACITY_MIN,
  ROOM_NUMBER_MAX_CHARACTERS,
  ROOM_NUMBER_MIN_CHARACTERS,
  ROOM_TYPE_MAX_CHARACTERS,
  RoomStatus,
  isRoomNumberValid,
  isRoomStatus,
  isRoomTypeValid,
  isRoomUuid,
  normalizeRoomNumber,
  normalizeRoomType,
  parseExactRoomRate,
  parseRoomCapacity,
} from "./room-validation";

export interface RoomActorContext {
  readonly actorStaffAccountId?: string | null;
  readonly actorLoginIdentifier?: string | null;
  readonly sourceIp?: string;
  readonly requestId?: string;
}

/** Safe Room projection returned by every Room operation. */
export interface RoomView {
  readonly id: string;
  readonly roomNumber: string;
  readonly roomType: string | null;
  readonly capacity: number;
  /** Canonical exact decimal string with two fractional digits. */
  readonly baseNightlyRate: string;
  readonly isActive: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateRoomCommand {
  readonly roomNumber: string;
  readonly roomType?: string | null;
  readonly capacity: number | string;
  readonly baseNightlyRate: string;
}

export interface UpdateRoomCommand {
  readonly roomNumber?: string;
  readonly roomType?: string | null;
  readonly capacity?: number | string;
  readonly baseNightlyRate?: string;
}

export interface RoomFieldIssue {
  readonly field: string;
  readonly rule: string;
}

/** HTTP 400 validation failure containing only safe field-level rules. */
export class RoomValidationError extends BadRequestException {
  readonly code = "ROOM_INVALID";
  readonly issues: readonly RoomFieldIssue[];

  constructor(issues: readonly RoomFieldIssue[]) {
    super({
      statusCode: 400,
      code: "ROOM_INVALID",
      message: "Check the highlighted fields and try again.",
      issues,
    });
    this.name = "RoomValidationError";
    this.issues = issues;
  }
}

/** HTTP 409 case-insensitive duplicate room number. */
export class DuplicateRoomNumberError extends ConflictException {
  readonly code = "ROOM_NUMBER_DUPLICATE";

  constructor() {
    super({
      statusCode: 409,
      code: "ROOM_NUMBER_DUPLICATE",
      message: "A room with that room number already exists.",
    });
    this.name = "DuplicateRoomNumberError";
  }
}

/** HTTP 409 when a confirmed or checked-in booking still uses the room. */
export class RoomDeactivationConflictError extends ConflictException {
  readonly code = "ROOM_DEACTIVATION_CONFLICT";
  readonly bookingReference: string | null;

  constructor(bookingReference: string | null = null) {
    super({
      statusCode: 409,
      code: "ROOM_DEACTIVATION_CONFLICT",
      message: `This room has a confirmed or checked-in booking${
        bookingReference !== null ? ` (${bookingReference})` : ""
      }. Check out, cancel or move that booking before deactivating the room.`,
      ...(bookingReference !== null ? { bookingReference } : {}),
    });
    this.name = "RoomDeactivationConflictError";
    this.bookingReference = bookingReference;
  }
}

/** HTTP 409 when a booking has more people than the requested capacity. */
export class RoomCapacityConflictError extends ConflictException {
  readonly code = "ROOM_CAPACITY_CONFLICT";

  constructor(bookingReference: string, occupants: number) {
    super({
      statusCode: 409,
      code: "ROOM_CAPACITY_CONFLICT",
      message: `Booking ${bookingReference} has ${occupants} people in this room. The capacity cannot be lower than that.`,
      bookingReference,
    });
    this.name = "RoomCapacityConflictError";
  }
}

/** HTTP 404 when the target room does not exist. */
export class RoomNotFoundError extends NotFoundException {
  readonly code = "ROOM_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "ROOM_NOT_FOUND",
      message: "The room could not be found.",
    });
    this.name = "RoomNotFoundError";
  }
}

interface ValidatedCreateRoom {
  readonly roomNumber: string;
  readonly roomType: string | null;
  readonly capacity: number;
  readonly baseNightlyRate: string;
}

interface ValidatedUpdateRoom {
  readonly hasRoomNumber: boolean;
  readonly roomNumber: string;
  readonly hasRoomType: boolean;
  readonly roomType: string | null;
  readonly hasCapacity: boolean;
  readonly capacity: number;
  readonly hasBaseNightlyRate: boolean;
  readonly baseNightlyRate: string;
}

interface ResolvedActor {
  readonly staffAccountId: string | null;
  readonly loginIdentifier: string | null;
}

const ROOM_NUMBER_RULE =
  `must contain ${ROOM_NUMBER_MIN_CHARACTERS} through ${ROOM_NUMBER_MAX_CHARACTERS} characters after trimming`;
const ROOM_TYPE_RULE =
  `must contain at most ${ROOM_TYPE_MAX_CHARACTERS} characters after trimming`;
const CAPACITY_RULE =
  `must be a whole number from ${ROOM_CAPACITY_MIN} through ${ROOM_CAPACITY_MAX}`;
const RATE_RULE =
  "must be a decimal string from 0.00 through 9,999,999.99 with at most two fractional digits";
const UNKNOWN_SOURCE_IP = "unknown";
const MAX_SOURCE_IP_LENGTH = 45;
const MAX_ACTOR_LOGIN_LENGTH = 254;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function validateCreateCommand(
  command: CreateRoomCommand,
): ValidatedCreateRoom {
  const issues: RoomFieldIssue[] = [];
  const source: Record<string, unknown> = isRecord(command)
    ? command
    : {};

  const roomNumber = normalizeRoomNumber(source.roomNumber);
  if (!isRoomNumberValid(roomNumber)) {
    issues.push({ field: "roomNumber", rule: ROOM_NUMBER_RULE });
  }

  let roomType: string | null = null;
  if (source.roomType !== undefined && source.roomType !== null) {
    if (typeof source.roomType !== "string") {
      issues.push({ field: "roomType", rule: ROOM_TYPE_RULE });
    } else {
      roomType = normalizeRoomType(source.roomType);
      if (!isRoomTypeValid(roomType)) {
        issues.push({ field: "roomType", rule: ROOM_TYPE_RULE });
      }
    }
  }

  const capacity = parseRoomCapacity(source.capacity);
  if (capacity === null) {
    issues.push({ field: "capacity", rule: CAPACITY_RULE });
  }

  const rate = parseExactRoomRate(source.baseNightlyRate);
  if (rate === null) {
    issues.push({ field: "baseNightlyRate", rule: RATE_RULE });
  }

  if (issues.length > 0) {
    throw new RoomValidationError(issues);
  }

  return {
    roomNumber,
    roomType,
    capacity: capacity as number,
    baseNightlyRate: (rate as { normalized: string }).normalized,
  };
}

function validateUpdateCommand(
  command: UpdateRoomCommand,
): ValidatedUpdateRoom {
  const issues: RoomFieldIssue[] = [];
  const source: Record<string, unknown> = isRecord(command)
    ? command
    : {};

  const hasRoomNumber = source.roomNumber !== undefined;
  const roomNumber = normalizeRoomNumber(source.roomNumber);
  if (hasRoomNumber && !isRoomNumberValid(roomNumber)) {
    issues.push({ field: "roomNumber", rule: ROOM_NUMBER_RULE });
  }

  const hasRoomType = source.roomType !== undefined;
  let roomType: string | null = null;
  if (hasRoomType && source.roomType !== null) {
    if (typeof source.roomType !== "string") {
      issues.push({ field: "roomType", rule: ROOM_TYPE_RULE });
    } else {
      roomType = normalizeRoomType(source.roomType);
      if (!isRoomTypeValid(roomType)) {
        issues.push({ field: "roomType", rule: ROOM_TYPE_RULE });
      }
    }
  }

  const hasCapacity = source.capacity !== undefined;
  const capacity = hasCapacity
    ? parseRoomCapacity(source.capacity)
    : null;
  if (hasCapacity && capacity === null) {
    issues.push({ field: "capacity", rule: CAPACITY_RULE });
  }

  const hasBaseNightlyRate = source.baseNightlyRate !== undefined;
  const rate = hasBaseNightlyRate
    ? parseExactRoomRate(source.baseNightlyRate)
    : null;
  if (hasBaseNightlyRate && rate === null) {
    issues.push({ field: "baseNightlyRate", rule: RATE_RULE });
  }

  if (
    !hasRoomNumber &&
    !hasRoomType &&
    !hasCapacity &&
    !hasBaseNightlyRate
  ) {
    issues.push({
      field: "form",
      rule: "at least one room detail must be supplied",
    });
  }

  if (issues.length > 0) {
    throw new RoomValidationError(issues);
  }

  return {
    hasRoomNumber,
    roomNumber,
    hasRoomType,
    roomType,
    hasCapacity,
    capacity: (capacity ?? ROOM_CAPACITY_MIN) as number,
    hasBaseNightlyRate,
    baseNightlyRate: rate?.normalized ?? "",
  };
}

function resolveActor(context: RoomActorContext): ResolvedActor {
  const staffAccountId = isNonEmptyString(context?.actorStaffAccountId)
    ? context.actorStaffAccountId.trim()
    : null;
  const loginIdentifier = isNonEmptyString(
    context?.actorLoginIdentifier,
  )
    ? context.actorLoginIdentifier.trim().slice(0, MAX_ACTOR_LOGIN_LENGTH)
    : null;

  if (staffAccountId === null && loginIdentifier === null) {
    throw new RoomValidationError([
      { field: "actor", rule: "an authenticated actor is required" },
    ]);
  }

  return { staffAccountId, loginIdentifier };
}

function resolveSourceIp(context: RoomActorContext): string {
  const supplied =
    typeof context?.sourceIp === "string" ? context.sourceIp : "";
  const canonical = canonicalizeSourceIp(supplied);

  return canonical.length === 0
    ? UNKNOWN_SOURCE_IP
    : canonical.slice(0, MAX_SOURCE_IP_LENGTH);
}

function resolveRoomId(roomId: string): string {
  if (!isRoomUuid(roomId)) {
    throw new RoomValidationError([
      { field: "id", rule: "must be a valid room identifier" },
    ]);
  }

  return roomId.toLowerCase();
}

function toRoomView(room: Room): RoomView {
  const storedRate =
    typeof room.baseNightlyRate === "string"
      ? room.baseNightlyRate
      : String(room.baseNightlyRate);
  const rate = parseExactRoomRate(storedRate);

  return Object.freeze({
    id: room.id,
    roomNumber: room.roomNumber,
    roomType: room.roomType ?? null,
    capacity: room.capacity,
    baseNightlyRate: rate?.normalized ?? storedRate,
    isActive: room.isActive,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  });
}

function isDuplicateRoomNumberViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const candidate = error as {
    code?: unknown;
    errno?: unknown;
    sqlState?: unknown;
    message?: unknown;
    driverError?: unknown;
  };

  if (
    candidate.code === "ER_DUP_ENTRY" ||
    candidate.errno === 1062 ||
    candidate.sqlState === "23000"
  ) {
    return true;
  }

  if (typeof candidate.message === "string") {
    const message = candidate.message.toLowerCase();
    if (
      message.includes("uq_rooms_room_number") ||
      message.includes("rooms.room_number")
    ) {
      return true;
    }
  }

  return (
    candidate.driverError !== error &&
    isDuplicateRoomNumberViolation(candidate.driverError)
  );
}

/**
 * Case-insensitive room-number lookup under the table's utf8mb4_unicode_ci
 * collation. The unique index remains the atomic authority; this
 * preliminary check produces the friendly HTTP 409 before insert/update.
 */
async function findRoomNumberConflict(
  manager: EntityManager,
  roomNumber: string,
  excludeRoomId?: string,
): Promise<Room | null> {
  const match = await manager.findOne(Room, {
    where: { roomNumber },
  });

  if (match === null || match.id === excludeRoomId) {
    return null;
  }

  return match;
}

async function lockRoomForUpdate(
  manager: EntityManager,
  roomId: string,
): Promise<Room | null> {
  return manager.findOne(Room, {
    where: { id: roomId },
    lock: { mode: "pessimistic_write" },
  });
}

/**
 * Transactional Administrator Room management.
 *
 * Every mutation and its audit event commit or roll back together. The Room
 * row is locked first, and every booking writer takes the same lock, so the
 * occupancy checks cannot race a new or changed booking.
 */
@Injectable()
export class RoomService {
  constructor(
    @InjectRepository(Room)
    private readonly rooms: Repository<Room>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async createRoom(
    command: CreateRoomCommand,
    context: RoomActorContext,
  ): Promise<RoomView> {
    const validated = validateCreateCommand(command);
    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);
    const roomId = randomUUID();
    const now = new Date();

    try {
      return await this.dataSource.transaction(async (manager) => {
        const duplicate = await findRoomNumberConflict(
          manager,
          validated.roomNumber,
        );

        if (duplicate !== null) {
          throw new DuplicateRoomNumberError();
        }

        const room = new Room();
        room.id = roomId;
        room.roomNumber = validated.roomNumber;
        room.roomType = validated.roomType;
        room.capacity = validated.capacity;
        room.baseNightlyRate = validated.baseNightlyRate;
        room.isActive = true;
        room.createdAt = now;
        room.updatedAt = now;

        await manager.save(room);

        await this.audit.record(
          {
            action: AuditAction.RoomCreated,
            outcome: AuditOutcome.Success,
            sourceIp,
            actorStaffAccountId: actor.staffAccountId,
            actorLoginIdentifier: actor.loginIdentifier,
            occurredAt: now,
            metadata: {
              roomId: room.id,
              changedFields: [
                "roomNumber",
                ...(room.roomType !== null ? ["roomType"] : []),
                "capacity",
                "baseNightlyRate",
                "status",
              ],
            },
          },
          manager,
        );

        return toRoomView(room);
      });
    } catch (error) {
      if (
        error instanceof DuplicateRoomNumberError ||
        !isDuplicateRoomNumberViolation(error)
      ) {
        throw error;
      }

      throw new DuplicateRoomNumberError();
    }
  }

  async updateRoom(
    roomId: string,
    command: UpdateRoomCommand,
    context: RoomActorContext,
  ): Promise<RoomView> {
    const id = resolveRoomId(roomId);
    const validated = validateUpdateCommand(command);
    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);

    try {
      return await this.dataSource.transaction(async (manager) => {
        const room = await lockRoomForUpdate(manager, id);
        if (room === null) {
          throw new RoomNotFoundError();
        }

        const nextRoomNumber = validated.hasRoomNumber
          ? validated.roomNumber
          : room.roomNumber;
        const nextRoomType = validated.hasRoomType
          ? validated.roomType
          : room.roomType;
        const nextCapacity = validated.hasCapacity
          ? validated.capacity
          : room.capacity;
        const nextRate = validated.hasBaseNightlyRate
          ? validated.baseNightlyRate
          : toRoomView(room).baseNightlyRate;

        const changedFields: Array<
          "roomNumber" | "roomType" | "capacity" | "baseNightlyRate"
        > = [];

        if (nextRoomNumber !== room.roomNumber) {
          changedFields.push("roomNumber");
        }
        if (nextRoomType !== (room.roomType ?? null)) {
          changedFields.push("roomType");
        }
        if (nextCapacity !== room.capacity) {
          changedFields.push("capacity");
        }
        if (nextRate !== toRoomView(room).baseNightlyRate) {
          changedFields.push("baseNightlyRate");
        }

        if (changedFields.length === 0) {
          return toRoomView(room);
        }

        if (changedFields.includes("roomNumber")) {
          const duplicate = await findRoomNumberConflict(
            manager,
            nextRoomNumber,
            room.id,
          );

          if (duplicate !== null) {
            throw new DuplicateRoomNumberError();
          }
        }

        if (nextCapacity < room.capacity) {
          await this.assertCapacitySupportsOccupants(
            manager,
            room.id,
            nextCapacity,
          );
        }

        const now = new Date();
        room.roomNumber = nextRoomNumber;
        room.roomType = nextRoomType;
        room.capacity = nextCapacity;
        room.baseNightlyRate = nextRate;
        room.updatedAt = now;

        await manager.save(room);

        await this.audit.record(
          {
            action: AuditAction.RoomUpdated,
            outcome: AuditOutcome.Success,
            sourceIp,
            actorStaffAccountId: actor.staffAccountId,
            actorLoginIdentifier: actor.loginIdentifier,
            occurredAt: now,
            metadata: {
              roomId: room.id,
              changedFields,
            },
          },
          manager,
        );

        return toRoomView(room);
      });
    } catch (error) {
      if (
        error instanceof DuplicateRoomNumberError ||
        !isDuplicateRoomNumberViolation(error)
      ) {
        throw error;
      }

      throw new DuplicateRoomNumberError();
    }
  }

  async setRoomStatus(
    roomId: string,
    status: RoomStatus | `${RoomStatus}`,
    context: RoomActorContext,
  ): Promise<RoomView> {
    const id = resolveRoomId(roomId);
    if (!isRoomStatus(status)) {
      throw new RoomValidationError([
        { field: "status", rule: "must be active or deactivated" },
      ]);
    }

    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);

    return this.dataSource.transaction(async (manager) => {
      const room = await lockRoomForUpdate(manager, id);
      if (room === null) {
        throw new RoomNotFoundError();
      }

      const nextIsActive = status === "active";
      if (room.isActive === nextIsActive) {
        return toRoomView(room);
      }

      if (!nextIsActive) {
        await this.assertDeactivationAllowed(manager, room.id);
      }

      const now = new Date();
      room.isActive = nextIsActive;
      room.updatedAt = now;

      await manager.save(room);

      await this.audit.record(
        {
          action: nextIsActive
            ? AuditAction.RoomReactivated
            : AuditAction.RoomDeactivated,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            roomId: room.id,
            changedFields: ["status"],
          },
        },
        manager,
      );

      return toRoomView(room);
    });
  }

  async activateRoom(
    roomId: string,
    context: RoomActorContext,
  ): Promise<RoomView> {
    return this.setRoomStatus(roomId, "active", context);
  }

  async deactivateRoom(
    roomId: string,
    context: RoomActorContext,
  ): Promise<RoomView> {
    return this.setRoomStatus(roomId, "deactivated", context);
  }

  async listRooms(): Promise<RoomView[]> {
    const rooms = await this.rooms.find({
      order: { roomNumber: "ASC", id: "ASC" },
    });

    return rooms.map((room) => toRoomView(room));
  }

  async getRoom(roomId: string): Promise<RoomView> {
    const id = resolveRoomId(roomId);
    const room = await this.rooms.findOne({ where: { id } });

    if (room === null) {
      throw new RoomNotFoundError();
    }

    return toRoomView(room);
  }

  /**
   * Rejects deactivation while any booking still occupies the room, including
   * an overstayed one. The read takes no lock: the caller holds the Room lock.
   */
  private async assertDeactivationAllowed(
    manager: EntityManager,
    roomId: string,
  ): Promise<void> {
    const booking = await manager.findOne(Booking, {
      where: { roomId, status: In([...INVENTORY_OCCUPYING_BOOKING_STATUSES]) },
      order: { arrivalDate: "ASC", id: "ASC" },
    });

    if (booking !== null) {
      throw new RoomDeactivationConflictError(booking.bookingReference);
    }
  }

  /** Rejects a capacity below the people in any occupying booking. */
  private async assertCapacitySupportsOccupants(
    manager: EntityManager,
    roomId: string,
    nextCapacity: number,
  ): Promise<void> {
    const bookings = await manager.find(Booking, {
      where: { roomId, status: In([...INVENTORY_OCCUPYING_BOOKING_STATUSES]) },
      order: { arrivalDate: "ASC", id: "ASC" },
    });
    const tooLarge = bookings.find(
      (booking) => booking.adultCount + booking.childCount > nextCapacity,
    );

    if (tooLarge !== undefined) {
      throw new RoomCapacityConflictError(
        tooLarge.bookingReference,
        tooLarge.adultCount + tooLarge.childCount,
      );
    }
  }

  /** Convenience aliases matching design/service naming variants. */
  async create(
    command: CreateRoomCommand,
    context: RoomActorContext,
  ): Promise<RoomView> {
    return this.createRoom(command, context);
  }

  async list(): Promise<RoomView[]> {
    return this.listRooms();
  }

  async get(roomId: string): Promise<RoomView> {
    return this.getRoom(roomId);
  }

  async update(
    roomId: string,
    command: UpdateRoomCommand,
    context: RoomActorContext,
  ): Promise<RoomView> {
    return this.updateRoom(roomId, command, context);
  }

  async setStatus(
    roomId: string,
    status: RoomStatus | `${RoomStatus}`,
    context: RoomActorContext,
  ): Promise<RoomView> {
    return this.setRoomStatus(roomId, status, context);
  }
}

export { RoomService as RoomsService };
export type { RoomStatus } from "./room-validation";