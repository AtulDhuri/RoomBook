import { randomUUID } from "node:crypto";

import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectDataSource, InjectRepository } from "@nestjs/typeorm";
import { DataSource, EntityManager, Repository } from "typeorm";

import { AuditAction, AuditService } from "../audit/audit.service";
import { AuditOutcome } from "../audit/audit-event.entity";
import { canonicalizeSourceIp } from "../auth/login-rate-limit.service";
import { SERVER_CLOCK, ServerClock } from "../property/server-clock";
import { isCanonicalDate, isRoomUuid } from "../rooms/room-validation";
import { BookingFoodNote } from "./booking-food-note.entity";
import { Booking, BookingStatus } from "./booking.entity";
import {
  isFoodNoteTextValid,
  normalizeFoodNoteText,
  NOTE_TEXT_RULE,
  SERVICE_DATE_RULE,
} from "./food-note.dto";

const MAX_SOURCE_IP_LENGTH = 45;
const MAX_ACTOR_LOGIN_LENGTH = 254;
const UNKNOWN_SOURCE_IP = "unknown";
const FOOD_NOTE_LOCK_ATTEMPTS = 2;

/** Booking statuses that accept note creation, editing, and removal. */
export const FOOD_NOTE_WRITABLE_BOOKING_STATUSES = [
  "confirmed",
  "checked_in",
] as const satisfies readonly BookingStatus[];

export function isFoodNoteWritableStatus(status: unknown): boolean {
  return (
    typeof status === "string" &&
    (FOOD_NOTE_WRITABLE_BOOKING_STATUSES as readonly string[]).includes(
      status,
    )
  );
}

/** Actor data resolved from the existing authenticated session. */
export interface FoodNoteActorContext {
  readonly actorStaffAccountId?: string | null;
  readonly actorLoginIdentifier?: string | null;
  readonly sourceIp?: string;
  readonly requestId?: string;
}

/** Safe projection returned by every operation. No monetary fields exist. */
export interface FoodNoteView {
  readonly id: string;
  readonly bookingId: string;
  readonly serviceDate: string | null;
  readonly noteText: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateFoodNoteCommand {
  readonly noteText?: unknown;
  readonly serviceDate?: unknown;
}

export interface UpdateFoodNoteCommand {
  readonly noteText?: unknown;
  readonly serviceDate?: unknown;
}

export interface FoodNoteFieldIssue {
  readonly field: string;
  readonly rule: string;
}

/** HTTP 400 validation failure containing only fixed field-level rules. */
export class FoodNoteValidationError extends BadRequestException {
  readonly code = "FOOD_NOTE_INVALID";
  readonly issues: readonly FoodNoteFieldIssue[];

  constructor(issues: readonly FoodNoteFieldIssue[]) {
    super({
      statusCode: 400,
      code: "FOOD_NOTE_INVALID",
      message: "Check the food note and try again.",
      fieldErrors: issues.map((issue) => ({
        field: issue.field,
        message: issue.rule,
      })),
      issues,
    });
    this.name = "FoodNoteValidationError";
    this.issues = Object.freeze([...issues]);
  }
}

/** HTTP 404 when the Booking does not exist. */
export class FoodNoteBookingNotFoundError extends NotFoundException {
  readonly code = "BOOKING_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "BOOKING_NOT_FOUND",
      message: "The booking could not be found.",
    });
    this.name = "FoodNoteBookingNotFoundError";
  }
}

/** HTTP 404 when the note does not belong to the supplied Booking. */
export class FoodNoteNotFoundError extends NotFoundException {
  readonly code = "FOOD_NOTE_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "FOOD_NOTE_NOT_FOUND",
      message: "The food note could not be found.",
    });
    this.name = "FoodNoteNotFoundError";
  }
}

/** HTTP 409 when the Booking is not `confirmed` or `checked_in`. */
export class FoodNoteBookingStateError extends ConflictException {
  readonly code = "FOOD_NOTE_BOOKING_STATE";

  constructor() {
    super({
      statusCode: 409,
      code: "FOOD_NOTE_BOOKING_STATE",
      message:
        "Food notes can only be changed while the booking is confirmed or checked in. Existing notes are kept.",
    });
    this.name = "FoodNoteBookingStateError";
  }
}

/** HTTP 409 after repeated deadlock or lock-wait timeout failures. */
export class FoodNoteLockConflictError extends ConflictException {
  readonly code = "FOOD_NOTE_LOCK_CONFLICT";

  constructor() {
    super({
      statusCode: 409,
      code: "FOOD_NOTE_LOCK_CONFLICT",
      message: "The booking is busy. Try the food note again.",
    });
    this.name = "FoodNoteLockConflictError";
  }
}

interface ResolvedActor {
  readonly staffAccountId: string;
  readonly loginIdentifier: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function requireBookingId(value: unknown): string {
  if (!isRoomUuid(value)) {
    throw new FoodNoteValidationError([
      { field: "bookingId", rule: "Choose a valid booking." },
    ]);
  }

  return value.toLowerCase();
}

function requireNoteId(value: unknown): string {
  if (!isRoomUuid(value)) {
    throw new FoodNoteValidationError([
      { field: "noteId", rule: "Choose a valid food note." },
    ]);
  }

  return value.toLowerCase();
}

function resolveActor(context: FoodNoteActorContext): ResolvedActor {
  const staffAccountId =
    typeof context?.actorStaffAccountId === "string"
      ? context.actorStaffAccountId.trim().toLowerCase()
      : "";
  const loginIdentifier = isNonEmptyString(context?.actorLoginIdentifier)
    ? context.actorLoginIdentifier.trim().slice(0, MAX_ACTOR_LOGIN_LENGTH)
    : null;

  if (!isRoomUuid(staffAccountId)) {
    throw new FoodNoteValidationError([
      {
        field: "actor",
        rule: "An authenticated staff account is required.",
      },
    ]);
  }

  return { staffAccountId, loginIdentifier };
}

function resolveSourceIp(context: FoodNoteActorContext): string {
  const supplied =
    typeof context?.sourceIp === "string" ? context.sourceIp : "";
  const canonical = canonicalizeSourceIp(supplied);

  return canonical.length === 0
    ? UNKNOWN_SOURCE_IP
    : canonical.slice(0, MAX_SOURCE_IP_LENGTH);
}

/** Returns a canonical date, null for empty/null, or throws a 400. */
function parseServiceDate(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }

  if (typeof value !== "string") {
    throw new FoodNoteValidationError([
      { field: "serviceDate", rule: SERVICE_DATE_RULE },
    ]);
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (!isCanonicalDate(trimmed)) {
    throw new FoodNoteValidationError([
      { field: "serviceDate", rule: SERVICE_DATE_RULE },
    ]);
  }

  return trimmed;
}

function validatedText(value: unknown): string {
  if (!isFoodNoteTextValid(value)) {
    throw new FoodNoteValidationError([
      { field: "noteText", rule: NOTE_TEXT_RULE },
    ]);
  }

  return normalizeFoodNoteText(value);
}

/** True when `arrival <= date < departure` (the half-open Stay_Interval). */
export function isDateInsideStay(
  date: string,
  arrivalDate: string,
  departureDate: string,
): boolean {
  return date >= arrivalDate && date < departureDate;
}

function assertDateInsideStay(date: string, booking: Booking): void {
  if (!isDateInsideStay(date, booking.arrivalDate, booking.departureDate)) {
    throw new FoodNoteValidationError([
      {
        field: "serviceDate",
        rule: "Choose a service date inside the stay, from the arrival date up to the night before departure.",
      },
    ]);
  }
}

function toFoodNoteView(note: BookingFoodNote): FoodNoteView {
  return Object.freeze({
    id: note.id,
    bookingId: note.bookingId,
    serviceDate: note.serviceDate ?? null,
    noteText: note.noteText,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
  });
}

function isRetryableLockError(error: unknown): boolean {
  if (!isRecord(error)) {
    return false;
  }

  if (
    error.code === "ER_LOCK_DEADLOCK" ||
    error.errno === 1213 ||
    error.sqlState === "40001" ||
    error.code === "ER_LOCK_WAIT_TIMEOUT" ||
    error.errno === 1205
  ) {
    return true;
  }

  return (
    error.driverError !== undefined &&
    error.driverError !== error &&
    isRetryableLockError(error.driverError)
  );
}

/**
 * Booking-scoped Food_Order_Note create, edit, remove, and list.
 *
 * Notes are free text for kitchen and front-desk staff. Writes lock the
 * Booking row, require `confirmed` or `checked_in`, and write their
 * Audit_Event in the same transaction. Reads never depend on Booking status
 * so terminal Bookings keep their notes visible. Audit metadata carries only
 * Guest, Booking, and note identifiers plus changed-field names; note text
 * and service dates are never audited. The service has no price, quantity,
 * charge, invoice, or Payment behavior and never touches Booking totals.
 */
@Injectable()
export class FoodNoteService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @InjectRepository(BookingFoodNote)
    private readonly notes: Repository<BookingFoodNote>,
    @InjectRepository(Booking)
    private readonly bookings: Repository<Booking>,
    private readonly audit: AuditService,
    @Inject(SERVER_CLOCK)
    private readonly serverClock: ServerClock,
  ) {}

  /** Notes for one Booking, ordered by service date then creation time. */
  async list(bookingId: string): Promise<FoodNoteView[]> {
    const id = requireBookingId(bookingId);
    const exists = await this.bookings.count({ where: { id } });

    if (exists === 0) {
      throw new FoodNoteBookingNotFoundError();
    }

    const notes = await this.notes.find({
      where: { bookingId: id },
      order: { serviceDate: "ASC", createdAt: "ASC", id: "ASC" },
    });

    return notes.map((note) => toFoodNoteView(note));
  }

  async create(
    bookingId: string,
    command: CreateFoodNoteCommand,
    context: FoodNoteActorContext,
  ): Promise<FoodNoteView> {
    const id = requireBookingId(bookingId);
    const source = isRecord(command) ? command : {};
    const noteText = validatedText(source.noteText);
    const serviceDate = parseServiceDate(source.serviceDate);
    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);
    const now = this.serverClock.now();

    return this.runWithBookingLock(id, async (manager, booking) => {
      this.assertWritable(booking);

      if (serviceDate !== null) {
        assertDateInsideStay(serviceDate, booking);
      }

      const note = new BookingFoodNote();
      note.id = randomUUID();
      note.bookingId = booking.id;
      note.serviceDate = serviceDate;
      note.noteText = noteText;
      note.createdByStaffAccountId = actor.staffAccountId;
      note.createdAt = new Date(now.getTime());
      note.updatedAt = new Date(now.getTime());

      await manager.save(note);

      await this.audit.record(
        {
          action: AuditAction.BookingFoodNoteCreated,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            guestId: booking.guestId,
            bookingId: booking.id,
            foodNoteId: note.id,
            changedFields:
              serviceDate === null
                ? ["noteText"]
                : ["noteText", "serviceDate"],
          },
        },
        manager,
      );

      return toFoodNoteView(note);
    });
  }

  async update(
    bookingId: string,
    noteId: string,
    command: UpdateFoodNoteCommand,
    context: FoodNoteActorContext,
  ): Promise<FoodNoteView> {
    const id = requireBookingId(bookingId);
    const targetId = requireNoteId(noteId);
    const source = isRecord(command) ? command : {};
    const hasText = source.noteText !== undefined;
    const hasDate = source.serviceDate !== undefined;

    if (!hasText && !hasDate) {
      throw new FoodNoteValidationError([
        {
          field: "form",
          rule: "Change the note text or service date before saving.",
        },
      ]);
    }

    const noteText = hasText ? validatedText(source.noteText) : undefined;
    const serviceDate = hasDate
      ? parseServiceDate(source.serviceDate)
      : undefined;
    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);
    const now = this.serverClock.now();

    return this.runWithBookingLock(id, async (manager, booking) => {
      this.assertWritable(booking);

      const note = await manager.findOne(BookingFoodNote, {
        where: { id: targetId, bookingId: booking.id },
        lock: { mode: "pessimistic_write" },
      });
      if (note === null) {
        throw new FoodNoteNotFoundError();
      }

      const changedFields: Array<"noteText" | "serviceDate"> = [];

      if (noteText !== undefined && noteText !== note.noteText) {
        changedFields.push("noteText");
      }

      if (serviceDate !== undefined && serviceDate !== note.serviceDate) {
        // An unchanged legacy date is not re-validated, so a note stays
        // editable after a stay modification moves the Stay_Interval.
        if (serviceDate !== null) {
          assertDateInsideStay(serviceDate, booking);
        }
        changedFields.push("serviceDate");
      }

      if (changedFields.length === 0) {
        return toFoodNoteView(note);
      }

      if (changedFields.includes("noteText") && noteText !== undefined) {
        note.noteText = noteText;
      }
      if (changedFields.includes("serviceDate") && serviceDate !== undefined) {
        note.serviceDate = serviceDate;
      }
      note.updatedAt = new Date(now.getTime());

      await manager.save(note);

      await this.audit.record(
        {
          action: AuditAction.BookingFoodNoteUpdated,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            guestId: booking.guestId,
            bookingId: booking.id,
            foodNoteId: note.id,
            changedFields,
          },
        },
        manager,
      );

      return toFoodNoteView(note);
    });
  }

  async remove(
    bookingId: string,
    noteId: string,
    context: FoodNoteActorContext,
  ): Promise<FoodNoteView> {
    const id = requireBookingId(bookingId);
    const targetId = requireNoteId(noteId);
    const actor = resolveActor(context);
    const sourceIp = resolveSourceIp(context);
    const now = this.serverClock.now();

    return this.runWithBookingLock(id, async (manager, booking) => {
      this.assertWritable(booking);

      const note = await manager.findOne(BookingFoodNote, {
        where: { id: targetId, bookingId: booking.id },
        lock: { mode: "pessimistic_write" },
      });
      if (note === null) {
        throw new FoodNoteNotFoundError();
      }

      const removed = toFoodNoteView(note);

      await manager.remove(note);

      await this.audit.record(
        {
          action: AuditAction.BookingFoodNoteRemoved,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            guestId: booking.guestId,
            bookingId: booking.id,
            foodNoteId: targetId,
          },
        },
        manager,
      );

      return removed;
    });
  }

  private assertWritable(booking: Booking): void {
    if (!isFoodNoteWritableStatus(booking.status)) {
      throw new FoodNoteBookingStateError();
    }
  }

  private async runWithBookingLock<T>(
    bookingId: string,
    operation: (manager: EntityManager, booking: Booking) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.dataSource.transaction(async (manager) => {
          const booking = await manager.findOne(Booking, {
            where: { id: bookingId },
            lock: { mode: "pessimistic_write" },
          });

          if (booking === null) {
            throw new FoodNoteBookingNotFoundError();
          }

          return operation(manager, booking);
        });
      } catch (error) {
        if (!isRetryableLockError(error)) {
          throw error;
        }

        if (attempt >= FOOD_NOTE_LOCK_ATTEMPTS) {
          throw new FoodNoteLockConflictError();
        }
      }
    }
  }
}

export { FoodNoteService as FoodNotesService };
