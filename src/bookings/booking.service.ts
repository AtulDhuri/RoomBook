import { randomUUID } from "node:crypto";

import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { EntityManager, In } from "typeorm";

import { AuditAction, AuditService } from "../audit/audit.service";
import { AuditOutcome } from "../audit/audit-event.entity";
import { parseTaxRule, stayTax, TaxRule } from "../billing/tax";
import { canonicalizeSourceIp } from "../auth/login-rate-limit.service";
import { CancellationPolicy } from "../cancellation-policies/cancellation-policy.entity";
import { Guest } from "../guests/guest.entity";
import { PropertySettingsService } from "../property/property-settings.service";
import { SERVER_CLOCK, ServerClock } from "../property/server-clock";
import { RoomPriceOverride } from "../rooms/room-price-override.entity";
import { Room } from "../rooms/room.entity";
import {
  isCanonicalDate,
  isRoomUuid,
  parseExactRoomRate,
} from "../rooms/room-validation";
import { AvailabilityService } from "./availability.service";
import { agreedStay, inclusiveTaxRule, splitRupees } from "./agreed-price";
import { allocateGuests } from "./guest-allocation";
import { BookingNightlyRate } from "./booking-nightly-rate.entity";
import {
  Booking,
  BookingStatus,
  INVENTORY_OCCUPYING_BOOKING_STATUSES,
} from "./booking.entity";
import { BookingReferenceService } from "./booking-reference.service";
import { InventoryLockService } from "./inventory-lock.service";

const MAX_STAY_NIGHTS = 366;
const MILLISECONDS_PER_DAY = 86_400_000;
const MAX_SOURCE_IP_LENGTH = 45;
const MAX_ACTOR_LOGIN_LENGTH = 254;
const UNKNOWN_SOURCE_IP = "unknown";

/** Actor data resolved from the existing authenticated session. */
export interface BookingActorContext {
  readonly actorStaffAccountId?: string | null;
  readonly actorLoginIdentifier?: string | null;
  readonly sourceIp?: string;
  readonly requestId?: string;
}

export interface CreateAdvanceBookingCommand {
  readonly guestId: string;
  readonly roomId: string;
  readonly arrivalDate: string;
  readonly departureDate: string;
  readonly adultCount: number;
  readonly childCount: number;
  readonly cancellationPolicyId: string;
}

export interface CreateWalkInBookingCommand {
  readonly guestId: string;
  readonly roomId: string;
  readonly departureDate: string;
  readonly adultCount: number;
  readonly childCount: number;
  readonly cancellationPolicyId: string;
}

/** The same stay for one or more rooms. Guest counts are for the whole party. */
export type CreateRoomBookingsCommand = Omit<
  CreateAdvanceBookingCommand,
  "roomId" | "arrivalDate"
> & {
  readonly roomIds: readonly string[];
  /** Ignored for a walk-in, which arrives on the business date. */
  readonly arrivalDate?: string;
};

/** An agreed total, and work that must commit together with the bookings. */
export interface RoomBookingExtras {
  /** Whole rupees for all the rooms and nights, tax included. */
  readonly agreedTotal?: number;
  readonly onCreated?: (manager: EntityManager, bookings: readonly Booking[]) => Promise<void>;
}

export interface BookingFieldIssue {
  readonly field: string;
  readonly rule: string;
}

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
    super({
      statusCode: 404,
      code: "GUEST_NOT_FOUND",
      message: "The guest could not be found.",
    });
    this.name = "BookingGuestNotFoundError";
  }
}

/** HTTP 409 when an inactive Guest is selected for a new Booking. */
export class BookingGuestInactiveError extends ConflictException {
  readonly code = "GUEST_INACTIVE";

  constructor() {
    super({
      statusCode: 409,
      code: "GUEST_INACTIVE",
      message: "The selected guest is inactive.",
    });
    this.name = "BookingGuestInactiveError";
  }
}

/** HTTP 404 when the selected Room does not exist. */
export class BookingRoomNotFoundError extends NotFoundException {
  readonly code = "ROOM_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "ROOM_NOT_FOUND",
      message: "The room could not be found.",
    });
    this.name = "BookingRoomNotFoundError";
  }
}

/** HTTP 409 when an inactive Room is selected for a new Booking. */
export class BookingRoomInactiveError extends ConflictException {
  readonly code = "ROOM_INACTIVE";

  constructor() {
    super({
      statusCode: 409,
      code: "ROOM_INACTIVE",
      message: "The selected room is inactive.",
    });
    this.name = "BookingRoomInactiveError";
  }
}

/** HTTP 404 when the selected Cancellation_Policy does not exist. */
export class BookingCancellationPolicyNotFoundError
  extends NotFoundException
{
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
export class BookingCancellationPolicyInactiveError
  extends ConflictException
{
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

export interface ResolvedActor {
  readonly staffAccountId: string;
  readonly loginIdentifier: string | null;
}

interface ValidatedBookingCommand {
  readonly guestId: string;
  readonly roomId: string;
  readonly policyId: string;
  readonly arrivalDate: string;
  readonly departureDate: string;
  readonly adultCount: number;
  readonly childCount: number;
  readonly nightCount: number;
}

/** One priced Night produced by `BookingService.priceStay`. */
export interface PricedNight {
  readonly stayDate: string;
  readonly minorUnits: number;
  /** Exact two-fractional-digit decimal string. */
  readonly nightlyRate: string;
}

/** Complete repricing result for one Room and Stay_Interval. */
export interface PricedStay {
  readonly nights: readonly PricedNight[];
  readonly totalMinorUnits: number;
  /** Exact two-fractional-digit decimal string. */
  readonly accommodationTotal: string;
}

export interface ExactRate {
  readonly minorUnits: number;
  readonly normalized: string;
}

const DATE_RULE = "must be a real calendar date in YYYY-MM-DD form";
const UUID_RULE = "must be a valid identifier";
const ADULT_COUNT_RULE = "must be a whole number of at least 1";
const CHILD_COUNT_RULE = "must be a whole number of at least 0";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function resolveUuid(
  value: unknown,
  field: string,
  issues: BookingFieldIssue[],
): string | null {
  if (!isRoomUuid(value)) {
    issues.push({ field, rule: UUID_RULE });
    return null;
  }

  return value.toLowerCase();
}

function resolveCount(
  value: unknown,
  field: string,
  minimum: number,
  rule: string,
  issues: BookingFieldIssue[],
): number | null {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < minimum
  ) {
    issues.push({ field, rule });
    return null;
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

export function validateStayDates(
  arrivalDate: string,
  departureDate: string,
  issues: BookingFieldIssue[],
): number | null {
  if (!isCanonicalDate(arrivalDate)) {
    issues.push({ field: "arrivalDate", rule: DATE_RULE });
  }
  if (!isCanonicalDate(departureDate)) {
    issues.push({ field: "departureDate", rule: DATE_RULE });
  }

  if (!isCanonicalDate(arrivalDate) || !isCanonicalDate(departureDate)) {
    return null;
  }

  if (departureDate <= arrivalDate) {
    issues.push({
      field: "departureDate",
      rule: "must be after arrivalDate",
    });
    return null;
  }

  const nights =
    (canonicalDateAsUtc(departureDate) - canonicalDateAsUtc(arrivalDate)) /
    MILLISECONDS_PER_DAY;

  if (!Number.isSafeInteger(nights) || nights > MAX_STAY_NIGHTS) {
    issues.push({
      field: "departureDate",
      rule: "stay must not exceed 366 nights",
    });
    return null;
  }

  return nights;
}

function validateAdvanceCommand(
  command: CreateAdvanceBookingCommand,
  businessDate: string,
): ValidatedBookingCommand {
  const source: Record<string, unknown> = isRecord(command)
    ? command
    : {};
  const issues: BookingFieldIssue[] = [];

  const guestId = resolveUuid(source.guestId, "guestId", issues);
  const roomId = resolveUuid(source.roomId, "roomId", issues);
  const policyId = resolveUuid(
    source.cancellationPolicyId,
    "cancellationPolicyId",
    issues,
  );
  const arrivalDate = isCanonicalDate(source.arrivalDate)
    ? source.arrivalDate
    : null;
  const departureDate = isCanonicalDate(source.departureDate)
    ? source.departureDate
    : null;

  if (arrivalDate === null) {
    issues.push({ field: "arrivalDate", rule: DATE_RULE });
  }
  if (departureDate === null) {
    issues.push({ field: "departureDate", rule: DATE_RULE });
  }

  const adultCount = resolveCount(
    source.adultCount,
    "adultCount",
    1,
    ADULT_COUNT_RULE,
    issues,
  );
  const childCount = resolveCount(
    source.childCount,
    "childCount",
    0,
    CHILD_COUNT_RULE,
    issues,
  );

  if (arrivalDate !== null && arrivalDate < businessDate) {
    issues.push({
      field: "arrivalDate",
      rule: "must be on or after the business date",
    });
  }

  const nightCount =
    arrivalDate !== null && departureDate !== null
      ? validateStayDates(arrivalDate, departureDate, issues)
      : null;

  if (
    issues.length > 0 ||
    guestId === null ||
    roomId === null ||
    policyId === null ||
    arrivalDate === null ||
    departureDate === null ||
    adultCount === null ||
    childCount === null ||
    nightCount === null
  ) {
    throw new BookingValidationError(issues);
  }

  return {
    guestId,
    roomId,
    policyId,
    arrivalDate,
    departureDate,
    adultCount,
    childCount,
    nightCount,
  };
}

function validateWalkInCommand(
  command: CreateWalkInBookingCommand,
  businessDate: string,
): ValidatedBookingCommand {
  const source: Record<string, unknown> = isRecord(command)
    ? command
    : {};
  const issues: BookingFieldIssue[] = [];

  const guestId = resolveUuid(source.guestId, "guestId", issues);
  const roomId = resolveUuid(source.roomId, "roomId", issues);
  const policyId = resolveUuid(
    source.cancellationPolicyId,
    "cancellationPolicyId",
    issues,
  );
  const departureDate = isCanonicalDate(source.departureDate)
    ? source.departureDate
    : null;

  if (departureDate === null) {
    issues.push({ field: "departureDate", rule: DATE_RULE });
  }

  const adultCount = resolveCount(
    source.adultCount,
    "adultCount",
    1,
    ADULT_COUNT_RULE,
    issues,
  );
  const childCount = resolveCount(
    source.childCount,
    "childCount",
    0,
    CHILD_COUNT_RULE,
    issues,
  );

  const nightCount =
    departureDate !== null
      ? validateStayDates(businessDate, departureDate, issues)
      : null;

  if (
    issues.length > 0 ||
    guestId === null ||
    roomId === null ||
    policyId === null ||
    departureDate === null ||
    adultCount === null ||
    childCount === null ||
    nightCount === null
  ) {
    throw new BookingValidationError(issues);
  }

  return {
    guestId,
    roomId,
    policyId,
    arrivalDate: businessDate,
    departureDate,
    adultCount,
    childCount,
    nightCount,
  };
}

export function resolveActor(context: BookingActorContext): ResolvedActor {
  const staffAccountId = isNonEmptyString(context?.actorStaffAccountId)
    ? context.actorStaffAccountId.trim().toLowerCase()
    : "";
  const loginIdentifier = isNonEmptyString(context?.actorLoginIdentifier)
    ? context.actorLoginIdentifier.trim().slice(0, MAX_ACTOR_LOGIN_LENGTH)
    : null;

  if (staffAccountId.length === 0 || staffAccountId.length > 36) {
    throw new BookingValidationError([
      { field: "actor", rule: "an authenticated staff account is required" },
    ]);
  }

  return { staffAccountId, loginIdentifier };
}

export function resolveSourceIp(context: BookingActorContext): string {
  const supplied =
    typeof context?.sourceIp === "string" ? context.sourceIp : "";
  const canonical = canonicalizeSourceIp(supplied);

  return canonical.length === 0
    ? UNKNOWN_SOURCE_IP
    : canonical.slice(0, MAX_SOURCE_IP_LENGTH);
}

export function exactStoredRate(value: string, label: string): ExactRate {
  const rate = parseExactRoomRate(
    typeof value === "string" ? value : String(value),
  );

  if (rate === null) {
    throw new Error(`A stored ${label} is not an exact decimal value.`);
  }

  return rate;
}

export function formatMinorUnits(minorUnits: number): string {
  if (!Number.isSafeInteger(minorUnits) || minorUnits < 0) {
    throw new Error("The accommodation total is outside the safe range.");
  }

  const major = Math.floor(minorUnits / 100);
  const fraction = String(minorUnits % 100).padStart(2, "0");
  return `${major}.${fraction}`;
}

export function enumerateNights(arrivalDate: string, nightCount: number): string[] {
  const arrival = canonicalDateAsUtc(arrivalDate);
  const nights: string[] = [];

  for (let index = 0; index < nightCount; index += 1) {
    nights.push(
      new Date(arrival + index * MILLISECONDS_PER_DAY)
        .toISOString()
        .slice(0, 10),
    );
  }

  return nights;
}

/**
 * Transactional advance and walk-in Booking creation.
 *
 * InventoryLockService owns the transaction and the Room lock. Every
 * guest/room/policy read, overlap check, pricing query, snapshot insert, and
 * audit write uses that transaction's EntityManager. The Booking_Reference
 * service supplies a database-unique reference without opening a nested
 * transaction, and an overlap conflict returns before any write.
 */
@Injectable()
export class BookingService {
  constructor(
    private readonly inventoryLocks: InventoryLockService,
    private readonly bookingReferences: BookingReferenceService,
    private readonly availability: AvailabilityService,
    private readonly propertySettings: PropertySettingsService,
    private readonly audit: AuditService,
    @Inject(SERVER_CLOCK)
    private readonly serverClock: ServerClock,
  ) {}

  async createAdvanceBooking(
    command: CreateAdvanceBookingCommand,
    actorContext: BookingActorContext,
  ): Promise<Booking> {
    const actor = resolveActor(actorContext);
    const sourceIp = resolveSourceIp(actorContext);
    const now = this.serverClock.now();
    const [businessDate, currencyCode] = await Promise.all([
      this.propertySettings.getBusinessDate(),
      this.propertySettings.getCurrencyCode(),
    ]);
    const validated = validateAdvanceCommand(command, businessDate);

    return this.createBooking(
      validated,
      actor,
      sourceIp,
      currencyCode,
      now,
      false,
    );
  }

  async createWalkInBooking(
    command: CreateWalkInBookingCommand,
    actorContext: BookingActorContext,
  ): Promise<Booking> {
    const actor = resolveActor(actorContext);
    const sourceIp = resolveSourceIp(actorContext);
    const now = this.serverClock.now();
    const [businessDate, currencyCode] = await Promise.all([
      this.propertySettings.getBusinessDate(),
      this.propertySettings.getCurrencyCode(),
    ]);
    const validated = validateWalkInCommand(command, businessDate);

    return this.createBooking(
      validated,
      actor,
      sourceIp,
      currencyCode,
      now,
      true,
    );
  }

  /**
   * Creates one Booking per selected room in a single transaction: either all
   * are saved or none. All Room rows are locked before any check, so two
   * requests for the same room cannot both succeed.
   *
   * `createGuest` saves a new guest inside that transaction and returns the id
   * to book, replacing `command.guestId`. A failed booking leaves no guest.
   */
  async createRoomBookings(
    command: CreateRoomBookingsCommand,
    actorContext: BookingActorContext,
    walkIn: boolean,
    createGuest?: (manager: EntityManager) => Promise<string>,
    extras: RoomBookingExtras = {},
  ): Promise<Booking[]> {
    const actor = resolveActor(actorContext);
    const sourceIp = resolveSourceIp(actorContext);
    const now = this.serverClock.now();
    const [businessDate, currencyCode] = await Promise.all([
      this.propertySettings.getBusinessDate(),
      this.propertySettings.getCurrencyCode(),
    ]);
    const { roomIds, ...shared } = command;
    if (!Array.isArray(roomIds) || roomIds.length === 0) {
      throw new BookingValidationError([
        { field: "roomId", rule: "Choose at least one room." },
      ]);
    }
    const perRoom = [...new Set(roomIds)].map((roomId) => {
      const single = { ...shared, roomId, arrivalDate: shared.arrivalDate ?? "" };
      return walkIn
        ? validateWalkInCommand(single, businessDate)
        : validateAdvanceCommand(single, businessDate);
    });

    return this.inventoryLocks.runWithInventoryLocks(
      perRoom.map((stay) => stay.roomId),
      null,
      async (manager) => {
        const rooms: Room[] = [];
        for (const stay of perRoom) {
          const room = await manager.findOne(Room, {
            where: { id: stay.roomId },
          });
          if (room === null) {
            throw new BookingRoomNotFoundError();
          }
          rooms.push(room);
        }

        // A single room keeps the party as entered and is checked as before.
        const shares =
          perRoom.length === 1
            ? [perRoom[0]]
            : allocateGuests(
                rooms.map((room) => room.capacity),
                perRoom[0].adultCount,
                perRoom[0].childCount,
              );
        if (shares === null) {
          throw new BookingValidationError([
            {
              field: "childCount",
              rule: "These rooms cannot take that many people. Choose another room, and give each room an adult.",
            },
          ]);
        }

        const newGuestId =
          createGuest === undefined ? null : await createGuest(manager);

        // Rooms share the agreed total in proportion to their standard totals.
        let agreed: number[] | null = null;
        if (extras.agreedTotal !== undefined) {
          const tax = parseTaxRule((await this.propertySettings.getSettings(manager)).taxRule);
          const weights: number[] = [];
          for (const [index, stay] of perRoom.entries()) {
            const standard = await this.priceStay(
              manager, rooms[index], stay.arrivalDate, stay.departureDate, stay.nightCount, tax,
            );
            weights.push(standard.totalMinorUnits);
          }
          agreed = splitRupees(extras.agreedTotal, weights);
        }

        const bookings: Booking[] = [];
        for (const [index, stay] of perRoom.entries()) {
          try {
            bookings.push(
              await this.writeBooking(
                manager,
                {
                  ...stay,
                  guestId: newGuestId ?? stay.guestId,
                  adultCount: shares[index].adultCount,
                  childCount: shares[index].childCount,
                },
                actor,
                sourceIp,
                currencyCode,
                now,
                walkIn,
                agreed?.[index] ?? null,
              ),
            );
          } catch (error) {
            if (error instanceof BookingInventoryConflictError) {
              // A repeat of a submission whose reply was lost lands here.
              // Say the booking exists rather than that nothing was saved.
              const saved = await this.findSameBooking(manager, {
                ...stay,
                guestId: newGuestId ?? stay.guestId,
              });
              if (saved !== null) {
                throw new ConflictException(
                  `This booking already exists: ${saved.bookingReference}, Room ${rooms[index].roomNumber}. No second booking was made.`,
                );
              }
              throw new ConflictException(
                `Room ${rooms[index].roomNumber} is no longer free for these dates. Nothing was saved.`,
              );
            }
            throw error;
          }
        }
        await extras.onCreated?.(manager, bookings);
        return bookings;
      },
    );
  }

  /**
   * The active booking of this room for exactly these dates and this guest.
   * A new guest typed again counts as the same person only when both the name
   * and the phone number match.
   */
  private async findSameBooking(
    manager: EntityManager,
    stay: Pick<ValidatedBookingCommand, "guestId" | "roomId" | "arrivalDate" | "departureDate">,
  ): Promise<Booking | null> {
    const booking = await manager.findOne(Booking, {
      where: {
        roomId: stay.roomId,
        arrivalDate: stay.arrivalDate,
        departureDate: stay.departureDate,
        status: In([...INVENTORY_OCCUPYING_BOOKING_STATUSES]),
      },
    });
    if (booking === null) {
      return null;
    }
    if (booking.guestId === stay.guestId) {
      return booking;
    }
    const identity = async (id: string): Promise<string | null> => {
      const guest = await manager.findOne(Guest, { where: { id } });
      const phone = (guest?.phone ?? "").replace(/\D/g, "").slice(-10);
      return guest === null || phone === ""
        ? null
        : `${guest.fullName.trim().replace(/\s+/g, " ").toLowerCase()}|${phone}`;
    };
    const wanted = await identity(stay.guestId);
    return wanted !== null && wanted === (await identity(booking.guestId)) ? booking : null;
  }

  private async createBooking(
    validated: ValidatedBookingCommand,
    actor: ResolvedActor,
    sourceIp: string,
    currencyCode: string,
    now: Date,
    walkIn: boolean,
  ): Promise<Booking> {
    return this.inventoryLocks.runWithInventoryLocks(
      [validated.roomId],
      null,
      (manager) =>
        this.writeBooking(
          manager,
          validated,
          actor,
          sourceIp,
          currencyCode,
          now,
          walkIn,
        ),
    );
  }

  /** Checks and writes one Booking. The caller holds the Room lock. */
  private async writeBooking(
    manager: EntityManager,
    validated: ValidatedBookingCommand,
    actor: ResolvedActor,
    sourceIp: string,
    currencyCode: string,
    now: Date,
    walkIn: boolean,
    agreedTotal: number | null = null,
  ): Promise<Booking> {
        const guest = await manager.findOne(Guest, {
          where: { id: validated.guestId },
          lock: { mode: "pessimistic_write" },
        });

        if (guest === null) {
          throw new BookingGuestNotFoundError();
        }
        if (guest.isActive !== true) {
          throw new BookingGuestInactiveError();
        }

        const room = await manager.findOne(Room, {
          where: { id: validated.roomId },
        });

        if (room === null) {
          throw new BookingRoomNotFoundError();
        }
        if (room.isActive !== true) {
          throw new BookingRoomInactiveError();
        }

        if (
          validated.adultCount + validated.childCount >
          room.capacity
        ) {
          throw new BookingValidationError([
            {
              field: "childCount",
              rule: "This room cannot take that many people. Choose a bigger room or more rooms.",
            },
          ]);
        }

        const policy = await manager.findOne(CancellationPolicy, {
          where: { id: validated.policyId },
        });

        if (policy === null) {
          throw new BookingCancellationPolicyNotFoundError();
        }
        if (policy.isActive !== true) {
          throw new BookingCancellationPolicyInactiveError();
        }

        const overlaps =
          await this.availability.findOverlappingBookingsForUpdate(
            validated.roomId,
            validated.arrivalDate,
            validated.departureDate,
            { manager },
          );

        if (overlaps.length > 0) {
          throw new BookingInventoryConflictError();
        }

        const settings = await this.propertySettings.getSettings(manager);
        const tax = parseTaxRule(settings.taxRule);
        const standardRule = tax === null || tax.mode === "none" ? null : tax;
        const agreed =
          agreedTotal === null ? null : agreedStay(agreedTotal, validated.nightCount);
        if (agreedTotal !== null && agreed === null) {
          throw new BookingValidationError([
            { field: "agreedTotal", rule: "Enter a total between ₹1 and ₹1,00,000 for each night." },
          ]);
        }
        const taxRule = agreed === null ? standardRule : inclusiveTaxRule(standardRule);
        const priced = await this.priceStay(
          manager,
          room,
          validated.arrivalDate,
          validated.departureDate,
          validated.nightCount,
          taxRule,
        );
        const nightlyRates =
          agreed === null
            ? priced.nights
            : priced.nights.map((night, index) => ({ ...night, nightlyRate: agreed.nights[index] }));
        const policyCharge = exactStoredRate(
          policy.lateChargeValue,
          "cancellation policy charge",
        );
        const status: BookingStatus = walkIn ? "checked_in" : "confirmed";

        const booking = new Booking();
        booking.id = randomUUID();
        booking.guestId = validated.guestId;
        booking.roomId = validated.roomId;
        booking.arrivalDate = validated.arrivalDate;
        booking.departureDate = validated.departureDate;
        booking.adultCount = validated.adultCount;
        booking.childCount = validated.childCount;
        booking.status = status;
        booking.currencyCode = currencyCode;
        booking.accommodationTotal = agreed?.total ?? priced.accommodationTotal;
        booking.taxRule = taxRule === null ? null : JSON.stringify(taxRule);
        booking.agreedNightlyRate = agreed?.nightlyRate ?? null;
        booking.cancellationPolicyId = policy.id;
        booking.cancellationPolicyName = policy.name;
        booking.cancellationCutoffDays = policy.cutoffDays;
        booking.cancellationChargeType = policy.lateChargeType;
        booking.cancellationChargeValue = policyCharge.normalized;
        booking.assessedCancellationCharge = null;
        booking.bookedAt = new Date(now.getTime());
        booking.checkedInAt = walkIn ? new Date(now.getTime()) : null;
        booking.checkedOutAt = null;
        booking.cancelledAt = null;
        booking.noShowAt = null;
        booking.createdByStaffAccountId = actor.staffAccountId;
        booking.updatedByStaffAccountId = actor.staffAccountId;
        booking.createdAt = new Date(now.getTime());
        booking.updatedAt = new Date(now.getTime());

        await this.saveBookingWithUniqueReference(manager, booking);

        const snapshots = nightlyRates.map((rate) => {
          const snapshot = new BookingNightlyRate();
          snapshot.bookingId = booking.id;
          snapshot.stayDate = rate.stayDate;
          snapshot.nightlyRate = rate.nightlyRate;
          return snapshot;
        });
        await manager.save(snapshots);

        const sharedMetadata = {
          bookingId: booking.id,
          bookingReference: booking.bookingReference,
          guestId: booking.guestId,
          roomId: booking.roomId,
        };

        await this.audit.record(
          {
            action: AuditAction.BookingCreated,
            outcome: AuditOutcome.Success,
            sourceIp,
            actorStaffAccountId: actor.staffAccountId,
            actorLoginIdentifier: actor.loginIdentifier,
            occurredAt: now,
            metadata: {
              ...sharedMetadata,
              changedFields: [
                "arrivalDate",
                "departureDate",
                "roomId",
                "status",
                ...(agreed === null ? [] : ["nightlyRate" as const]),
              ],
              newArrivalDate: booking.arrivalDate,
              newDepartureDate: booking.departureDate,
              newBookingStatus: status,
            },
          },
          manager,
        );

        if (walkIn) {
          await this.audit.record(
            {
              action: AuditAction.BookingCheckedIn,
              outcome: AuditOutcome.Success,
              sourceIp,
              actorStaffAccountId: actor.staffAccountId,
              actorLoginIdentifier: actor.loginIdentifier,
              occurredAt: now,
              metadata: {
                ...sharedMetadata,
                changedFields: ["status"],
                previousBookingStatus: "confirmed",
                newBookingStatus: status,
              },
            },
            manager,
          );
        }

        return booking;
  }

  /**
   * Prices every Night of `[arrivalDate, departureDate)` for one Room using
   * the Room's base rate and any applicable price override at call time.
   *
   * This is the single repricing routine shared by Booking creation and
   * Booking modification. It only reads; the caller owns the transaction
   * (and the Room lock) and writes the returned snapshots. `nightCount`
   * must be the validated Night count of the interval.
   */
  async priceStay(
    manager: EntityManager,
    room: Pick<Room, "id" | "baseNightlyRate">,
    arrivalDate: string,
    departureDate: string,
    nightCount: number,
    taxRule: TaxRule | null = null,
    agreedRate: string | null = null,
  ): Promise<PricedStay> {
    const nights = enumerateNights(arrivalDate, nightCount);
    const overrides = await this.findApplicableOverrides(
      manager,
      room.id,
      arrivalDate,
      departureDate,
    );
    const baseRate = exactStoredRate(
      room.baseNightlyRate,
      "room base nightly rate",
    );
    const pricedNights = nights.map((night) => {
      const override = overrides.find(
        (candidate) =>
          candidate.startDate <= night && candidate.endDate > night,
      );
      const rate = agreedRate
        ? exactStoredRate(agreedRate, "agreed price")
        : override
          ? exactStoredRate(override.nightlyRate, "price override")
          : baseRate;

      return {
        stayDate: night,
        minorUnits: rate.minorUnits,
        nightlyRate: rate.normalized,
      };
    });
    // Night rates are stored as priced; the total includes any tax.
    const totalMinorUnits = stayTax(
      pricedNights.map((night) => night.minorUnits),
      taxRule,
    ).total;

    return {
      nights: pricedNights,
      totalMinorUnits,
      accommodationTotal: formatMinorUnits(totalMinorUnits),
    };
  }

  private async findApplicableOverrides(
    manager: EntityManager,
    roomId: string,
    arrivalDate: string,
    departureDate: string,
  ): Promise<RoomPriceOverride[]> {
    return manager
      .createQueryBuilder(RoomPriceOverride, "priceOverride")
      .where("priceOverride.roomId = :roomId", { roomId })
      .andWhere("priceOverride.startDate < :departureDate", {
        departureDate,
      })
      .andWhere("priceOverride.endDate > :arrivalDate", { arrivalDate })
      .orderBy("priceOverride.startDate", "DESC")
      .addOrderBy("priceOverride.id", "ASC")
      .getMany();
  }

  private async saveBookingWithUniqueReference(
    manager: EntityManager,
    booking: Booking,
  ): Promise<void> {
    if (typeof this.bookingReferences.withUniqueReference === "function") {
      await this.bookingReferences.withUniqueReference(
        async (reference) => {
          booking.bookingReference = reference;
          await manager.save(booking);
          return booking;
        },
        manager,
      );
      return;
    }

    const reference = await this.bookingReferences.generate(manager);
    booking.bookingReference = reference;
    await manager.save(booking);
  }
}

export { BookingService as BookingsService };