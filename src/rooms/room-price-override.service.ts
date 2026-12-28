import { randomUUID } from "node:crypto";

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectDataSource, InjectRepository } from "@nestjs/typeorm";
import { DataSource, EntityManager, Repository } from "typeorm";

import { AuditAction, AuditService } from "../audit/audit.service";
import { AuditOutcome } from "../audit/audit-event.entity";
import { canonicalizeSourceIp } from "../auth/login-rate-limit.service";
import { RoomPriceOverride } from "./room-price-override.entity";
import { Room } from "./room.entity";
import {
  isCanonicalDate,
  isRoomUuid,
  parseExactRoomRate,
} from "./room-validation";

export interface RoomPriceOverrideActorContext {
  readonly actorStaffAccountId?: string | null;
  readonly actorLoginIdentifier?: string | null;
  readonly sourceIp?: string;
  readonly requestId?: string;
}

/** Safe Room price-override projection returned by every operation. */
export interface RoomPriceOverrideView {
  readonly id: string;
  readonly roomId: string;
  /** Inclusive first Night in canonical `YYYY-MM-DD` form. */
  readonly startDate: string;
  /** Exclusive end date in canonical `YYYY-MM-DD` form. */
  readonly endDate: string;
  /** Canonical exact decimal string with two fractional digits. */
  readonly nightlyRate: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateRoomPriceOverrideCommand {
  readonly startDate: string;
  readonly endDate: string;
  readonly nightlyRate: string;
}

export interface UpdateRoomPriceOverrideCommand {
  readonly startDate?: string;
  readonly endDate?: string;
  readonly nightlyRate?: string;
}

export interface RoomPriceOverrideFieldIssue {
  readonly field: string;
  readonly rule: string;
}

/** HTTP 400 validation failure containing only safe field-level rules. */
export class RoomPriceOverrideValidationError extends BadRequestException {
  readonly code = "ROOM_PRICE_OVERRIDE_INVALID";
  readonly issues: readonly RoomPriceOverrideFieldIssue[];

  constructor(issues: readonly RoomPriceOverrideFieldIssue[]) {
    super({
      statusCode: 400,
      code: "ROOM_PRICE_OVERRIDE_INVALID",
      message: "Check the highlighted fields and try again.",
      fieldErrors: issues.map((issue) => ({
        field: issue.field,
        message: issue.rule,
      })),
      issues,
    });
    this.name = "RoomPriceOverrideValidationError";
    this.issues = issues;
  }
}

/** HTTP 404 when the target Room does not exist. */
export class RoomPriceOverrideRoomNotFoundError extends NotFoundException {
  readonly code = "ROOM_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "ROOM_NOT_FOUND",
      message: "The room could not be found.",
    });
    this.name = "RoomPriceOverrideRoomNotFoundError";
  }
}

/** HTTP 404 when the override does not exist for the given Room. */
export class RoomPriceOverrideNotFoundError extends NotFoundException {
  readonly code = "ROOM_PRICE_OVERRIDE_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "ROOM_PRICE_OVERRIDE_NOT_FOUND",
      message: "The price override could not be found.",
    });
    this.name = "RoomPriceOverrideNotFoundError";
  }
}

/** HTTP 409 half-open date-range overlap for the same Room. */
export class OverlappingRoomPriceOverrideError extends ConflictException {
  readonly code = "ROOM_PRICE_OVERRIDE_OVERLAP";

  constructor() {
    super({
      statusCode: 409,
      code: "ROOM_PRICE_OVERRIDE_OVERLAP",
      message:
        "This date range overlaps an existing price override for the room.",
    });
    this.name = "OverlappingRoomPriceOverrideError";
  }
}

interface ValidatedCreateOverride {
  readonly startDate: string;
  readonly endDate: string;
  readonly nightlyRate: string;
}

interface ValidatedUpdateOverride {
  readonly hasStartDate: boolean;
  readonly startDate: string;
  readonly hasEndDate: boolean;
  readonly endDate: string;
  readonly hasNightlyRate: boolean;
  readonly nightlyRate: string;
}

interface ResolvedActor {
  readonly staffAccountId: string | null;
  readonly loginIdentifier: string | null;
}

const DATE_RULE = "must be a real calendar date in YYYY-MM-DD form";
const DATE_ORDER_RULE = "must be after the start date";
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

function resolveRoomId(roomId: string): string {
  if (!isRoomUuid(roomId)) {
    throw new RoomPriceOverrideValidationError([
      { field: "roomId", rule: "must be a valid room identifier" },
    ]);
  }

  return roomId.toLowerCase();
}

function resolveOverrideId(overrideId: string): string {
  if (!isRoomUuid(overrideId)) {
    throw new RoomPriceOverrideValidationError([
      { field: "overrideId", rule: "must be a valid price override identifier" },
    ]);
  }

  return overrideId.toLowerCase();
}

function validateDateField(
  value: unknown,
  field: string,
  issues: RoomPriceOverrideFieldIssue[],
): string | null {
  if (!isCanonicalDate(value)) {
    issues.push({ field, rule: DATE_RULE });
    return null;
  }

  return value;
}

function validateCreateCommand(
  command: CreateRoomPriceOverrideCommand,
): ValidatedCreateOverride {
  const source: Record<string, unknown> = isRecord(command)
    ? command
    : {};
  const issues: RoomPriceOverrideFieldIssue[] = [];

  const startDate = validateDateField(
    source.startDate,
    "startDate",
    issues,
  );
  const endDate = validateDateField(source.endDate, "endDate", issues);
  const rate = parseExactRoomRate(source.nightlyRate);

  if (rate === null) {
    issues.push({ field: "nightlyRate", rule: RATE_RULE });
  }

  if (
    startDate !== null &&
    endDate !== null &&
    startDate >= endDate
  ) {
    issues.push({ field: "endDate", rule: DATE_ORDER_RULE });
  }

  if (issues.length > 0) {
    throw new RoomPriceOverrideValidationError(issues);
  }

  return {
    startDate: startDate as string,
    endDate: endDate as string,
    nightlyRate: (rate as { normalized: string }).normalized,
  };
}

function validateUpdateCommand(
  command: UpdateRoomPriceOverrideCommand,
): ValidatedUpdateOverride {
  const source: Record<string, unknown> = isRecord(command)
    ? command
    : {};
  const issues: RoomPriceOverrideFieldIssue[] = [];

  const hasStartDate = source.startDate !== undefined;
  const startDate = hasStartDate
    ? validateDateField(source.startDate, "startDate", issues)
    : null;

  const hasEndDate = source.endDate !== undefined;
  const endDate = hasEndDate
    ? validateDateField(source.endDate, "endDate", issues)
    : null;

  const hasNightlyRate = source.nightlyRate !== undefined;
  const rate = hasNightlyRate
    ? parseExactRoomRate(source.nightlyRate)
    : null;

  if (hasNightlyRate && rate === null) {
    issues.push({ field: "nightlyRate", rule: RATE_RULE });
  }

  if (!hasStartDate && !hasEndDate && !hasNightlyRate) {
    issues.push({
      field: "form",
      rule: "at least one price override detail must be supplied",
    });
  }

  if (
    startDate !== null &&
    endDate !== null &&
    startDate >= endDate
  ) {
    issues.push({ field: "endDate", rule: DATE_ORDER_RULE });
  }

  if (issues.length > 0) {
    throw new RoomPriceOverrideValidationError(issues);
  }

  return {
    hasStartDate,
    startDate: startDate ?? "",
    hasEndDate,
    endDate: endDate ?? "",
    hasNightlyRate,
    nightlyRate: rate?.normalized ?? "",
  };
}

function resolveActor(
  context: RoomPriceOverrideActorContext,
): ResolvedActor {
  const staffAccountId = isNonEmptyString(context?.actorStaffAccountId)
    ? context.actorStaffAccountId.trim()
    : null;
  const loginIdentifier = isNonEmptyString(
    context?.actorLoginIdentifier,
  )
    ? context.actorLoginIdentifier.trim().slice(0, MAX_ACTOR_LOGIN_LENGTH)
    : null;

  if (staffAccountId === null && loginIdentifier === null) {
    throw new RoomPriceOverrideValidationError([
      { field: "actor", rule: "an authenticated actor is required" },
    ]);
  }

  return { staffAccountId, loginIdentifier };
}

function resolveSourceIp(context: RoomPriceOverrideActorContext): string {
  const supplied =
    typeof context?.sourceIp === "string" ? context.sourceIp : "";
  const canonical = canonicalizeSourceIp(supplied);

  return canonical.length === 0
    ? UNKNOWN_SOURCE_IP
    : canonical.slice(0, MAX_SOURCE_IP_LENGTH);
}

function toRoomPriceOverrideView(
  override: RoomPriceOverride,
): RoomPriceOverrideView {
  const storedRate =
    typeof override.nightlyRate === "string"
      ? override.nightlyRate
      : String(override.nightlyRate);
  const rate = parseExactRoomRate(storedRate);

  return Object.freeze({
    id: override.id,
    roomId: override.roomId,
    startDate: override.startDate,
    endDate: override.endDate,
    nightlyRate: rate?.normalized ?? storedRate,
    createdAt: override.createdAt,
    updatedAt: override.updatedAt,
  });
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
 * Finds a half-open [start, end) overlap for the same Room.
 *
 * Adjacent ranges (`existing.end_date == new start_date`) do not overlap.
 * Every value is bound as a query parameter.
 */
async function findOverlappingOverride(
  manager: EntityManager,
  roomId: string,
  startDate: string,
  endDate: string,
  excludeOverrideId?: string,
): Promise<RoomPriceOverride | null> {
  const builder = manager
    .createQueryBuilder(RoomPriceOverride, "priceOverride")
    .where("priceOverride.roomId = :roomId", { roomId })
    .andWhere("priceOverride.startDate < :endDate", { endDate })
    .andWhere("priceOverride.endDate > :startDate", { startDate });

  if (excludeOverrideId !== undefined) {
    builder.andWhere("priceOverride.id <> :excludeOverrideId", {
      excludeOverrideId,
    });
  }

  return builder.limit(1).getOne();
}

/**
 * Transactional Room price-override management.
 *
 * The Room row is locked before every write so concurrent create/edit
 * requests cannot both pass the overlap check. The audit event shares the
 * same transaction. No Booking snapshot table exists in this increment, so
 * changes affect only later pricing resolution.
 */
@Injectable()
export class RoomPriceOverrideService {
  constructor(
    @InjectRepository(Room)
    private readonly rooms: Repository<Room>,
    @InjectRepository(RoomPriceOverride)
    private readonly overrides: Repository<RoomPriceOverride>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async list(roomId: string): Promise<RoomPriceOverrideView[]> {
    const id = resolveRoomId(roomId);
    const room = await this.rooms.findOne({ where: { id } });

    if (room === null) {
      throw new RoomPriceOverrideRoomNotFoundError();
    }

    const overrides = await this.overrides.find({
      where: { roomId: id },
      order: { startDate: "ASC", endDate: "ASC", id: "ASC" },
    });

    return overrides.map((override) => toRoomPriceOverrideView(override));
  }

  async get(
    roomId: string,
    overrideId: string,
  ): Promise<RoomPriceOverrideView> {
    const id = resolveRoomId(roomId);
    const override = await this.overrides.findOne({
      where: { id: resolveOverrideId(overrideId), roomId: id },
    });

    if (override === null) {
      throw new RoomPriceOverrideNotFoundError();
    }

    return toRoomPriceOverrideView(override);
  }

  async create(
    roomId: string,
    command: CreateRoomPriceOverrideCommand,
    context: RoomPriceOverrideActorContext,
  ): Promise<RoomPriceOverrideView> {
    const id = resolveRoomId(roomId);
    const validated = validateCreateCommand(command);
    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);
    const overrideId = randomUUID();
    const now = new Date();

    return this.dataSource.transaction(async (manager) => {
      const room = await lockRoomForUpdate(manager, id);
      if (room === null) {
        throw new RoomPriceOverrideRoomNotFoundError();
      }

      const overlap = await findOverlappingOverride(
        manager,
        id,
        validated.startDate,
        validated.endDate,
      );

      if (overlap !== null) {
        throw new OverlappingRoomPriceOverrideError();
      }

      const override = new RoomPriceOverride();
      override.id = overrideId;
      override.roomId = id;
      override.startDate = validated.startDate;
      override.endDate = validated.endDate;
      override.nightlyRate = validated.nightlyRate;
      override.createdAt = now;
      override.updatedAt = now;

      await manager.save(override);

      await this.audit.record(
        {
          action: AuditAction.RoomPriceOverrideCreated,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            roomId: id,
            overrideId: override.id,
            changedFields: ["startDate", "endDate", "nightlyRate"],
          },
        },
        manager,
      );

      return toRoomPriceOverrideView(override);
    });
  }

  async update(
    roomId: string,
    overrideId: string,
    command: UpdateRoomPriceOverrideCommand,
    context: RoomPriceOverrideActorContext,
  ): Promise<RoomPriceOverrideView> {
    const id = resolveRoomId(roomId);
    const targetId = resolveOverrideId(overrideId);
    const validated = validateUpdateCommand(command);
    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);

    return this.dataSource.transaction(async (manager) => {
      const room = await lockRoomForUpdate(manager, id);
      if (room === null) {
        throw new RoomPriceOverrideRoomNotFoundError();
      }

      const override = await this.findOverride(manager, id, targetId);
      if (override === null) {
        throw new RoomPriceOverrideNotFoundError();
      }

      const current = toRoomPriceOverrideView(override);
      const nextStartDate = validated.hasStartDate
        ? validated.startDate
        : current.startDate;
      const nextEndDate = validated.hasEndDate
        ? validated.endDate
        : current.endDate;
      const nextNightlyRate = validated.hasNightlyRate
        ? validated.nightlyRate
        : current.nightlyRate;

      if (nextStartDate >= nextEndDate) {
        throw new RoomPriceOverrideValidationError([
          { field: "endDate", rule: DATE_ORDER_RULE },
        ]);
      }

      const changedFields: Array<
        "startDate" | "endDate" | "nightlyRate"
      > = [];

      if (nextStartDate !== current.startDate) {
        changedFields.push("startDate");
      }
      if (nextEndDate !== current.endDate) {
        changedFields.push("endDate");
      }
      if (nextNightlyRate !== current.nightlyRate) {
        changedFields.push("nightlyRate");
      }

      if (changedFields.length === 0) {
        return current;
      }

      const overlap = await findOverlappingOverride(
        manager,
        id,
        nextStartDate,
        nextEndDate,
        targetId,
      );

      if (overlap !== null) {
        throw new OverlappingRoomPriceOverrideError();
      }

      const now = new Date();
      override.startDate = nextStartDate;
      override.endDate = nextEndDate;
      override.nightlyRate = nextNightlyRate;
      override.updatedAt = now;

      await manager.save(override);

      await this.audit.record(
        {
          action: AuditAction.RoomPriceOverrideUpdated,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            roomId: id,
            overrideId: override.id,
            changedFields,
          },
        },
        manager,
      );

      return toRoomPriceOverrideView(override);
    });
  }

  async remove(
    roomId: string,
    overrideId: string,
    context: RoomPriceOverrideActorContext,
  ): Promise<RoomPriceOverrideView> {
    const id = resolveRoomId(roomId);
    const targetId = resolveOverrideId(overrideId);
    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);

    return this.dataSource.transaction(async (manager) => {
      const room = await lockRoomForUpdate(manager, id);
      if (room === null) {
        throw new RoomPriceOverrideRoomNotFoundError();
      }

      const override = await this.findOverride(manager, id, targetId);
      if (override === null) {
        throw new RoomPriceOverrideNotFoundError();
      }

      const removed = toRoomPriceOverrideView(override);
      const now = new Date();

      await manager.remove(override);

      await this.audit.record(
        {
          action: AuditAction.RoomPriceOverrideRemoved,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            roomId: id,
            overrideId: targetId,
          },
        },
        manager,
      );

      return removed;
    });
  }

  private async findOverride(
    manager: EntityManager,
    roomId: string,
    overrideId: string,
  ): Promise<RoomPriceOverride | null> {
    return manager.findOne(RoomPriceOverride, {
      where: { id: overrideId, roomId },
    });
  }

  /** Convenience aliases matching design/service naming variants. */
  async listOverrides(roomId: string): Promise<RoomPriceOverrideView[]> {
    return this.list(roomId);
  }

  async getOverride(
    roomId: string,
    overrideId: string,
  ): Promise<RoomPriceOverrideView> {
    return this.get(roomId, overrideId);
  }

  async createOverride(
    roomId: string,
    command: CreateRoomPriceOverrideCommand,
    context: RoomPriceOverrideActorContext,
  ): Promise<RoomPriceOverrideView> {
    return this.create(roomId, command, context);
  }

  async updateOverride(
    roomId: string,
    overrideId: string,
    command: UpdateRoomPriceOverrideCommand,
    context: RoomPriceOverrideActorContext,
  ): Promise<RoomPriceOverrideView> {
    return this.update(roomId, overrideId, command, context);
  }

  async removeOverride(
    roomId: string,
    overrideId: string,
    context: RoomPriceOverrideActorContext,
  ): Promise<RoomPriceOverrideView> {
    return this.remove(roomId, overrideId, context);
  }
}

export { RoomPriceOverrideService as RoomPriceOverridesService };