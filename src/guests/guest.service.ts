import { randomUUID } from "node:crypto";

import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectDataSource, InjectRepository } from "@nestjs/typeorm";
import { DataSource, EntityManager, Repository } from "typeorm";

import { AuditAction, AuditService } from "../audit/audit.service";
import { AuditOutcome } from "../audit/audit-event.entity";
import { canonicalizeSourceIp } from "../auth/login-rate-limit.service";
import { Guest } from "./guest.entity";
import {
  GUEST_ADDRESS_MAX_CHARACTERS,
  GUEST_EMAIL_MAX_CHARACTERS,
  GUEST_FULL_NAME_MAX_CHARACTERS,
  GUEST_FULL_NAME_MIN_CHARACTERS,
  GUEST_IDENTITY_REFERENCE_MAX_CHARACTERS,
  isGuestPhoneValid,
  GUEST_SEARCH_MAX_CHARACTERS,
  GuestStatus,
  isGuestEmailValid,
  isGuestFullNameValid,
  isGuestOptionalTextValid,
  isGuestSearchValid,
  isGuestStatus,
  isGuestUuid,
  normalizeGuestFullName,
  normalizeGuestOptionalText,
} from "./guest-validation";

export interface GuestActorContext {
  readonly actorStaffAccountId?: string | null;
  readonly actorLoginIdentifier?: string | null;
  readonly sourceIp?: string;
  readonly requestId?: string;
}

/** Safe Guest projection returned by every Guest operation. */
export interface GuestView {
  readonly id: string;
  readonly fullName: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly address: string | null;
  readonly identityReference: string | null;
  readonly isActive: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateGuestCommand {
  readonly fullName: string;
  readonly phone?: string | null;
  readonly email?: string | null;
  readonly address?: string | null;
  readonly identityReference?: string | null;
}

export interface UpdateGuestCommand {
  readonly fullName?: string;
  readonly phone?: string | null;
  readonly email?: string | null;
  readonly address?: string | null;
  readonly identityReference?: string | null;
}

export interface GuestFieldIssue {
  readonly field: string;
  readonly rule: string;
}

/** HTTP 400 validation failure containing only safe field-level rules. */
export class GuestValidationError extends BadRequestException {
  readonly code = "GUEST_INVALID";
  readonly issues: readonly GuestFieldIssue[];

  constructor(issues: readonly GuestFieldIssue[]) {
    super({
      statusCode: 400,
      code: "GUEST_INVALID",
      message: "Check the highlighted fields and try again.",
      issues,
    });
    this.name = "GuestValidationError";
    this.issues = issues;
  }
}

/** HTTP 404 when the target guest does not exist. */
export class GuestNotFoundError extends NotFoundException {
  readonly code = "GUEST_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "GUEST_NOT_FOUND",
      message: "The guest could not be found.",
    });
    this.name = "GuestNotFoundError";
  }
}

interface ValidatedCreateGuest {
  readonly fullName: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly address: string | null;
  readonly identityReference: string | null;
}

interface ValidatedUpdateGuest {
  readonly hasFullName: boolean;
  readonly fullName: string;
  readonly hasPhone: boolean;
  readonly phone: string | null;
  readonly hasEmail: boolean;
  readonly email: string | null;
  readonly hasAddress: boolean;
  readonly address: string | null;
  readonly hasIdentityReference: boolean;
  readonly identityReference: string | null;
}

interface ResolvedActor {
  readonly staffAccountId: string | null;
  readonly loginIdentifier: string | null;
}

const FULL_NAME_RULE =
  `must contain ${GUEST_FULL_NAME_MIN_CHARACTERS} through ${GUEST_FULL_NAME_MAX_CHARACTERS} characters after trimming`;
const PHONE_RULE =
  "must be a phone number with 10 to 12 digits";
const EMAIL_RULE =
  `must be one valid email address of at most ${GUEST_EMAIL_MAX_CHARACTERS} characters`;
const ADDRESS_RULE =
  `must contain at most ${GUEST_ADDRESS_MAX_CHARACTERS} characters after trimming`;
const IDENTITY_REFERENCE_RULE =
  `must contain at most ${GUEST_IDENTITY_REFERENCE_MAX_CHARACTERS} characters after trimming`;
const SEARCH_RULE =
  `must contain at most ${GUEST_SEARCH_MAX_CHARACTERS} characters and no control characters`;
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
  command: CreateGuestCommand,
): ValidatedCreateGuest {
  const issues: GuestFieldIssue[] = [];
  const source: Record<string, unknown> = isRecord(command)
    ? command
    : {};

  const fullName = normalizeGuestFullName(source.fullName);
  if (!isGuestFullNameValid(fullName)) {
    issues.push({ field: "fullName", rule: FULL_NAME_RULE });
  }

  if (!isGuestPhoneValid(source.phone)) {
    issues.push({ field: "phone", rule: PHONE_RULE });
  }
  if (!isGuestEmailValid(source.email)) {
    issues.push({ field: "email", rule: EMAIL_RULE });
  }
  if (
    !isGuestOptionalTextValid(
      source.address,
      GUEST_ADDRESS_MAX_CHARACTERS,
    )
  ) {
    issues.push({ field: "address", rule: ADDRESS_RULE });
  }
  if (
    !isGuestOptionalTextValid(
      source.identityReference,
      GUEST_IDENTITY_REFERENCE_MAX_CHARACTERS,
    )
  ) {
    issues.push({
      field: "identityReference",
      rule: IDENTITY_REFERENCE_RULE,
    });
  }

  if (issues.length > 0) {
    throw new GuestValidationError(issues);
  }

  return {
    fullName,
    phone: normalizeGuestOptionalText(source.phone),
    email: normalizeGuestOptionalText(source.email),
    address: normalizeGuestOptionalText(source.address),
    identityReference: normalizeGuestOptionalText(
      source.identityReference,
    ),
  };
}

function validateUpdateCommand(
  command: UpdateGuestCommand,
): ValidatedUpdateGuest {
  const issues: GuestFieldIssue[] = [];
  const source: Record<string, unknown> = isRecord(command)
    ? command
    : {};

  const hasFullName = source.fullName !== undefined;
  const fullName = normalizeGuestFullName(source.fullName);
  if (hasFullName && !isGuestFullNameValid(fullName)) {
    issues.push({ field: "fullName", rule: FULL_NAME_RULE });
  }

  const hasPhone = source.phone !== undefined;
  if (
    hasPhone &&
    !isGuestPhoneValid(source.phone)
  ) {
    issues.push({ field: "phone", rule: PHONE_RULE });
  }

  const hasEmail = source.email !== undefined;
  if (hasEmail && !isGuestEmailValid(source.email)) {
    issues.push({ field: "email", rule: EMAIL_RULE });
  }

  const hasAddress = source.address !== undefined;
  if (
    hasAddress &&
    !isGuestOptionalTextValid(
      source.address,
      GUEST_ADDRESS_MAX_CHARACTERS,
    )
  ) {
    issues.push({ field: "address", rule: ADDRESS_RULE });
  }

  const hasIdentityReference = source.identityReference !== undefined;
  if (
    hasIdentityReference &&
    !isGuestOptionalTextValid(
      source.identityReference,
      GUEST_IDENTITY_REFERENCE_MAX_CHARACTERS,
    )
  ) {
    issues.push({
      field: "identityReference",
      rule: IDENTITY_REFERENCE_RULE,
    });
  }

  if (
    !hasFullName &&
    !hasPhone &&
    !hasEmail &&
    !hasAddress &&
    !hasIdentityReference
  ) {
    issues.push({
      field: "form",
      rule: "at least one guest detail must be supplied",
    });
  }

  if (issues.length > 0) {
    throw new GuestValidationError(issues);
  }

  return {
    hasFullName,
    fullName,
    hasPhone,
    phone: normalizeGuestOptionalText(source.phone),
    hasEmail,
    email: normalizeGuestOptionalText(source.email),
    hasAddress,
    address: normalizeGuestOptionalText(source.address),
    hasIdentityReference,
    identityReference: normalizeGuestOptionalText(
      source.identityReference,
    ),
  };
}

function resolveActor(context: GuestActorContext): ResolvedActor {
  const staffAccountId = isNonEmptyString(context?.actorStaffAccountId)
    ? context.actorStaffAccountId.trim()
    : null;
  const loginIdentifier = isNonEmptyString(
    context?.actorLoginIdentifier,
  )
    ? context.actorLoginIdentifier.trim().slice(0, MAX_ACTOR_LOGIN_LENGTH)
    : null;

  if (staffAccountId === null && loginIdentifier === null) {
    throw new GuestValidationError([
      { field: "actor", rule: "an authenticated actor is required" },
    ]);
  }

  return { staffAccountId, loginIdentifier };
}

function resolveSourceIp(context: GuestActorContext): string {
  const supplied =
    typeof context?.sourceIp === "string" ? context.sourceIp : "";
  const canonical = canonicalizeSourceIp(supplied);

  return canonical.length === 0
    ? UNKNOWN_SOURCE_IP
    : canonical.slice(0, MAX_SOURCE_IP_LENGTH);
}

function resolveGuestId(guestId: string): string {
  if (!isGuestUuid(guestId)) {
    throw new GuestValidationError([
      { field: "id", rule: "must be a valid guest identifier" },
    ]);
  }

  return guestId.toLowerCase();
}

function toGuestView(guest: Guest): GuestView {
  return Object.freeze({
    id: guest.id,
    fullName: guest.fullName,
    phone: guest.phone ?? null,
    email: guest.email ?? null,
    address: guest.address ?? null,
    identityReference: guest.identityReference ?? null,
    isActive: guest.isActive === true,
    createdAt: guest.createdAt,
    updatedAt: guest.updatedAt,
  });
}

async function lockGuestForUpdate(
  manager: EntityManager,
  guestId: string,
): Promise<Guest | null> {
  return manager.findOne(Guest, {
    where: { id: guestId },
    lock: { mode: "pessimistic_write" },
  });
}

/**
 * Escapes LIKE metacharacters so supplied search text is matched literally.
 * The query uses `ESCAPE '!'`, so only bound parameters carry request data.
 */
function escapeLikePattern(value: string): string {
  return value.replace(/[!%_]/g, "!$&");
}

/**
 * Transactional Guest management for both staff roles.
 *
 * Every mutation and its audit event commit or roll back together. Guests are
 * never deleted: status changes preserve all existing references. Audit
 * metadata contains only the guest identifier and safe changed-field names;
 * contact values and identity references are never included.
 */
@Injectable()
export class GuestService {
  constructor(
    @InjectRepository(Guest)
    private readonly guests: Repository<Guest>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  /**
   * Pass `transaction` to save the guest as part of the caller's transaction,
   * so it is rolled back with it and takes no second pool connection.
   */
  async createGuest(
    command: CreateGuestCommand,
    context: GuestActorContext,
    transaction?: EntityManager,
  ): Promise<GuestView> {
    const validated = validateCreateCommand(command);
    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);
    const now = new Date();

    const create = async (manager: EntityManager): Promise<GuestView> => {
      const guest = new Guest();
      guest.id = randomUUID();
      guest.fullName = validated.fullName;
      guest.phone = validated.phone;
      guest.email = validated.email;
      guest.address = validated.address;
      guest.identityReference = validated.identityReference;
      guest.isActive = true;
      guest.createdAt = now;
      guest.updatedAt = now;

      await manager.save(guest);

      await this.audit.record(
        {
          action: AuditAction.GuestCreated,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            guestId: guest.id,
            changedFields: ["fullName", "status"],
          },
        },
        manager,
      );

      return toGuestView(guest);
    };

    return transaction === undefined
      ? this.dataSource.transaction(create)
      : create(transaction);
  }

  async updateGuest(
    guestId: string,
    command: UpdateGuestCommand,
    context: GuestActorContext,
  ): Promise<GuestView> {
    const id = resolveGuestId(guestId);
    const validated = validateUpdateCommand(command);
    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);

    return this.dataSource.transaction(async (manager) => {
      const guest = await lockGuestForUpdate(manager, id);
      if (guest === null) {
        throw new GuestNotFoundError();
      }

      const nextFullName = validated.hasFullName
        ? validated.fullName
        : guest.fullName;
      const nextPhone = validated.hasPhone ? validated.phone : guest.phone;
      const nextEmail = validated.hasEmail ? validated.email : guest.email;
      const nextAddress = validated.hasAddress
        ? validated.address
        : guest.address;
      const nextIdentityReference = validated.hasIdentityReference
        ? validated.identityReference
        : guest.identityReference;

      // Only names of safe, allowlisted fields are audited. Contact values
      // and identity references are deliberately excluded.
      const changedFields: Array<"fullName"> = [];
      if (nextFullName !== guest.fullName) {
        changedFields.push("fullName");
      }

      const contactChanged =
        nextPhone !== (guest.phone ?? null) ||
        nextEmail !== (guest.email ?? null) ||
        nextAddress !== (guest.address ?? null) ||
        nextIdentityReference !== (guest.identityReference ?? null);

      if (changedFields.length === 0 && !contactChanged) {
        return toGuestView(guest);
      }

      const now = new Date();
      guest.fullName = nextFullName;
      guest.phone = nextPhone;
      guest.email = nextEmail;
      guest.address = nextAddress;
      guest.identityReference = nextIdentityReference;
      guest.updatedAt = now;

      await manager.save(guest);

      await this.audit.record(
        {
          action: AuditAction.GuestUpdated,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            guestId: guest.id,
            ...(changedFields.length > 0 ? { changedFields } : {}),
          },
        },
        manager,
      );

      return toGuestView(guest);
    });
  }

  async setGuestStatus(
    guestId: string,
    status: GuestStatus | `${GuestStatus}`,
    context: GuestActorContext,
  ): Promise<GuestView> {
    const id = resolveGuestId(guestId);
    if (!isGuestStatus(status)) {
      throw new GuestValidationError([
        { field: "status", rule: "must be active or deactivated" },
      ]);
    }

    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);

    return this.dataSource.transaction(async (manager) => {
      const guest = await lockGuestForUpdate(manager, id);
      if (guest === null) {
        throw new GuestNotFoundError();
      }

      const nextIsActive = status === "active";
      if (guest.isActive === nextIsActive) {
        return toGuestView(guest);
      }

      const now = new Date();
      guest.isActive = nextIsActive;
      guest.updatedAt = now;

      await manager.save(guest);

      await this.audit.record(
        {
          action: nextIsActive
            ? AuditAction.GuestReactivated
            : AuditAction.GuestDeactivated,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            guestId: guest.id,
            changedFields: ["status"],
          },
        },
        manager,
      );

      return toGuestView(guest);
    });
  }

  async listGuests(): Promise<GuestView[]> {
    const guests = await this.guests.find({
      order: { isActive: "DESC", fullName: "ASC", id: "ASC" },
    });

    return guests.map((guest) => toGuestView(guest));
  }

  /**
   * Parameterized search over full name, phone, email, and identity
   * reference. Supplied text is always a bound parameter, never SQL.
   */
  async searchGuests(searchTerm: string): Promise<GuestView[]> {
    if (typeof searchTerm !== "string") {
      throw new GuestValidationError([
        { field: "search", rule: SEARCH_RULE },
      ]);
    }

    const term = searchTerm.trim();
    if (term.length === 0) {
      return this.listGuests();
    }

    if (!isGuestSearchValid(term)) {
      throw new GuestValidationError([
        { field: "search", rule: SEARCH_RULE },
      ]);
    }

    const pattern = `%${escapeLikePattern(term)}%`;
    const guests = await this.guests
      .createQueryBuilder("guest")
      .where("guest.fullName LIKE :pattern ESCAPE '!'", { pattern })
      .orWhere("guest.phone LIKE :pattern ESCAPE '!'", { pattern })
      .orWhere("guest.email LIKE :pattern ESCAPE '!'", { pattern })
      .orWhere("guest.identityReference LIKE :pattern ESCAPE '!'", {
        pattern,
      })
      .orderBy("guest.isActive", "DESC")
      .addOrderBy("guest.fullName", "ASC")
      .addOrderBy("guest.id", "ASC")
      .getMany();

    return guests.map((guest) => toGuestView(guest));
  }

  async getGuest(guestId: string): Promise<GuestView> {
    const id = resolveGuestId(guestId);
    const guest = await this.guests.findOne({ where: { id } });

    if (guest === null) {
      throw new GuestNotFoundError();
    }

    return toGuestView(guest);
  }

  async activateGuest(
    guestId: string,
    context: GuestActorContext,
  ): Promise<GuestView> {
    return this.setGuestStatus(guestId, "active", context);
  }

  async deactivateGuest(
    guestId: string,
    context: GuestActorContext,
  ): Promise<GuestView> {
    return this.setGuestStatus(guestId, "deactivated", context);
  }

  /** Convenience aliases matching design/service naming variants. */
  async list(): Promise<GuestView[]> {
    return this.listGuests();
  }

  async search(searchTerm: string): Promise<GuestView[]> {
    return this.searchGuests(searchTerm);
  }

  async get(guestId: string): Promise<GuestView> {
    return this.getGuest(guestId);
  }

  async create(
    command: CreateGuestCommand,
    context: GuestActorContext,
  ): Promise<GuestView> {
    return this.createGuest(command, context);
  }

  async update(
    guestId: string,
    command: UpdateGuestCommand,
    context: GuestActorContext,
  ): Promise<GuestView> {
    return this.updateGuest(guestId, command, context);
  }

  async setStatus(
    guestId: string,
    status: GuestStatus | `${GuestStatus}`,
    context: GuestActorContext,
  ): Promise<GuestView> {
    return this.setGuestStatus(guestId, status, context);
  }
}

export { GuestService as GuestsService };
export type { GuestStatus } from "./guest-validation";