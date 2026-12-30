import { randomUUID } from "node:crypto";

import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectDataSource, InjectRepository } from "@nestjs/typeorm";
import { DataSource, EntityManager, In, MoreThanOrEqual, Repository } from "typeorm";

import { AuditAction, AuditService } from "../audit/audit.service";
import { AuditOutcome } from "../audit/audit-event.entity";
import { canonicalizeSourceIp } from "../auth/login-rate-limit.service";
import { Booking } from "../bookings/booking.entity";
import { parseExactMoney } from "../common/money/exact-money";
import { SERVER_CLOCK, ServerClock } from "../property/server-clock";
import { isRoomUuid, parseExactRoomRate } from "../rooms/room-validation";
import { Payment, PAYMENT_METHODS, PaymentMethod } from "./payment.entity";

const MAX_SOURCE_IP_LENGTH = 45;
const MAX_ACTOR_LOGIN_LENGTH = 254;
const MAX_REFERENCE_CHARACTERS = 120;
const UNKNOWN_SOURCE_IP = "unknown";
const PAYMENT_LOCK_ATTEMPTS = 2;
/** A payment like one recorded this recently needs a confirmation. */
export const DUPLICATE_WARNING_MINUTES = 15;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const PAYMENT_METHOD_SET = new Set<string>(PAYMENT_METHODS);

const PAYMENT_COMMAND_FIELDS = [
  "amount",
  "method",
  "externalReference",
  "submissionKey",
  "confirmDuplicate",
] as const;

/**
 * Field names that must never enter the offline register even when a caller
 * supplies them. The unknown-field check rejects them too; this list makes
 * the card/gateway/online-status exclusion explicit.
 */
const FORBIDDEN_PAYMENT_FIELDS = new Set([
  "cardnumber",
  "cardverificationcode",
  "cvv",
  "cvc",
  "cid",
  "cardexpiry",
  "expiry",
  "expirymonth",
  "expiryyear",
  "expirydate",
  "magneticstripe",
  "track1",
  "track2",
  "carddata",
  "pan",
  "gatewayid",
  "gatewayreference",
  "gatewaytransactionid",
  "paymentgateway",
  "paymentgatewayid",
  "processorid",
  "processorreference",
  "transactionid",
  "hostedcheckoutid",
  "checkoutid",
  "paymentlink",
  "paymentlinkid",
  "webhookid",
  "status",
  "paymentstatus",
  "onlinestatus",
  "gatewaystatus",
  "transactionstatus",
  "paidonline",
  "isonline",
  "note",
  "notes",
  "paymentnote",
  "paymentnotes",
]);

/** Actor data resolved from the existing authenticated session. */
export interface PaymentActorContext {
  readonly actorStaffAccountId?: string | null;
  readonly actorLoginIdentifier?: string | null;
  readonly sourceIp?: string;
  readonly requestId?: string;
}

/**
 * Runtime input shape. Unknown properties are deliberately visible so the
 * service can reject card, gateway, online-status, and other extra fields.
 */
export interface RecordPaymentCommand {
  readonly amount?: unknown;
  readonly method?: unknown;
  readonly externalReference?: unknown;
  /** One-time key of the form; a repeat returns the payment already saved. */
  readonly submissionKey?: unknown;
  /** Id of the similar payment the user was shown and chose to repeat. */
  readonly confirmDuplicate?: unknown;
  readonly [key: string]: unknown;
}

export interface PaymentFieldIssue {
  readonly field: string;
  readonly rule: string;
}

/** HTTP 400 validation failure containing only safe field-level rules. */
export class PaymentValidationError extends BadRequestException {
  readonly code = "PAYMENT_INVALID";
  readonly issues: readonly PaymentFieldIssue[];

  constructor(issues: readonly PaymentFieldIssue[]) {
    super({
      statusCode: 400,
      code: "PAYMENT_INVALID",
      message: "Check the payment details and try again.",
      issues,
    });
    this.name = "PaymentValidationError";
    this.issues = Object.freeze([...issues]);
  }
}

/** HTTP 404 when the target Booking does not exist. */
export class PaymentBookingNotFoundError extends NotFoundException {
  readonly code = "BOOKING_NOT_FOUND";

  constructor() {
    super({
      statusCode: 404,
      code: "BOOKING_NOT_FOUND",
      message: "The booking could not be found.",
    });
    this.name = "PaymentBookingNotFoundError";
  }
}

/** HTTP 409 when the locked Booking has no outstanding balance. */
export class PaymentNoBalanceError extends ConflictException {
  readonly code = "PAYMENT_NO_BALANCE";

  constructor() {
    super({
      statusCode: 409,
      code: "PAYMENT_NO_BALANCE",
      message: "This booking has no outstanding balance to pay.",
    });
    this.name = "PaymentNoBalanceError";
  }
}

/** HTTP 409 when a Payment would exceed the locked balance. */
export class PaymentBalanceExceededError extends ConflictException {
  readonly code = "PAYMENT_BALANCE_EXCEEDED";

  constructor() {
    super({
      statusCode: 409,
      code: "PAYMENT_BALANCE_EXCEEDED",
      message:
        "The payment is more than the outstanding balance. Refresh the booking and try again.",
    });
    this.name = "PaymentBalanceExceededError";
  }
}

/**
 * HTTP 409 asking for confirmation: the same amount and method was recorded for
 * this booking moments ago. Nothing is saved; a confirmed resubmission is.
 */
export class PossibleDuplicatePaymentError extends ConflictException {
  readonly code = "PAYMENT_POSSIBLE_DUPLICATE";

  constructor(readonly earlier: Pick<Payment, "id" | "amount" | "method" | "paidAt">) {
    super({
      statusCode: 409,
      code: "PAYMENT_POSSIBLE_DUPLICATE",
      message:
        "A similar payment was recently recorded for this booking. Confirm to record another payment.",
    });
    this.name = "PossibleDuplicatePaymentError";
  }
}

/** HTTP 409 when a used submission key arrives with different details. */
export class PaymentSubmissionReusedError extends ConflictException {
  readonly code = "PAYMENT_ALREADY_RECORDED";

  constructor() {
    super({
      statusCode: 409,
      code: "PAYMENT_ALREADY_RECORDED",
      message:
        "A payment from this form was already recorded. Open the booking to check it before recording another.",
    });
    this.name = "PaymentSubmissionReusedError";
  }
}

function isDuplicateSubmissionKey(error: unknown): boolean {
  const candidate = error as { code?: unknown; message?: unknown } | null;

  return (
    candidate?.code === "ER_DUP_ENTRY" &&
    String(candidate.message).includes("UQ_payments_submission_key")
  );
}

/** HTTP 409 after repeated deadlock or lock-wait timeout failures. */
export class PaymentLockConflictError extends ConflictException {
  readonly code = "PAYMENT_LOCK_CONFLICT";

  constructor() {
    super({
      statusCode: 409,
      code: "PAYMENT_LOCK_CONFLICT",
      message: "The booking is busy. Try the payment again.",
    });
    this.name = "PaymentLockConflictError";
  }
}

interface ValidatedPaymentCommand {
  readonly amount: ExactMoney;
  readonly method: PaymentMethod;
  readonly externalReference: string | null;
  readonly submissionKey: string;
  readonly confirmDuplicate: string | null;
}

interface ResolvedPaymentActor {
  readonly staffAccountId: string;
  readonly loginIdentifier: string | null;
}

interface ExactMoney {
  readonly minorUnits: number;
  readonly normalized: string;
}

/** Exact payment and balance values, all as two-fractional-digit strings. */
export interface PaymentBalanceProjection {
  readonly bookingId: string;
  readonly currencyCode: string;
  readonly paymentTotal: string;
  /** Alias for paymentTotal used by balance formulas. */
  readonly paidTotal: string;
  readonly effectiveCharge: string;
  readonly outstandingBalance: string;
  readonly overpaymentAmount: string;
}

export type PaymentBalance = PaymentBalanceProjection;

export type BalanceBooking = Pick<
  Booking,
  | "id"
  | "currencyCode"
  | "status"
  | "accommodationTotal"
  | "assessedCancellationCharge"
>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function codePointLength(value: string): number {
  return [...value].length;
}

function requireBookingId(value: unknown): string {
  if (!isRoomUuid(value)) {
    throw new PaymentValidationError([
      { field: "bookingId", rule: "must be a valid booking identifier" },
    ]);
  }

  return value.toLowerCase();
}

function resolveActor(context: PaymentActorContext): ResolvedPaymentActor {
  const staffAccountId =
    typeof context?.actorStaffAccountId === "string"
      ? context.actorStaffAccountId.trim().toLowerCase()
      : "";
  const loginIdentifier =
    isNonEmptyString(context?.actorLoginIdentifier)
      ? context.actorLoginIdentifier
          .trim()
          .slice(0, MAX_ACTOR_LOGIN_LENGTH)
      : null;

  if (!isRoomUuid(staffAccountId)) {
    throw new PaymentValidationError([
      { field: "actor", rule: "an authenticated staff account is required" },
    ]);
  }

  return { staffAccountId, loginIdentifier };
}

function resolveSourceIp(context: PaymentActorContext): string {
  const supplied =
    typeof context?.sourceIp === "string" ? context.sourceIp : "";
  const canonical = canonicalizeSourceIp(supplied);

  return canonical.length === 0
    ? UNKNOWN_SOURCE_IP
    : canonical.slice(0, MAX_SOURCE_IP_LENGTH);
}

function validatePaymentCommand(command: unknown): ValidatedPaymentCommand {
  if (!isRecord(command)) {
    throw new PaymentValidationError([
      { field: "payment", rule: "a payment command is required" },
    ]);
  }

  const issues: PaymentFieldIssue[] = [];

  for (const key of Object.keys(command)) {
    if ((PAYMENT_COMMAND_FIELDS as readonly string[]).includes(key)) {
      continue;
    }

    issues.push({
      field: key,
      rule: FORBIDDEN_PAYMENT_FIELDS.has(key.toLowerCase())
        ? "card data, gateway identifiers, online payment status, and free-text notes are not accepted"
        : "is not an allowed payment field",
    });
  }

  const amount = parseExactRoomRate(command.amount);
  if (amount === null || amount.minorUnits <= 0) {
    issues.push({
      field: "amount",
      rule: "must be a positive decimal string no greater than 9,999,999.99 with at most two fractional digits",
    });
  }

  const method = command.method;
  if (
    typeof method !== "string" ||
    !PAYMENT_METHOD_SET.has(method)
  ) {
    issues.push({
      field: "method",
      rule: `must be one of ${PAYMENT_METHODS.join(", ")}`,
    });
  }

  let externalReference: string | null = null;
  if (command.externalReference !== undefined && command.externalReference !== null) {
    if (typeof command.externalReference !== "string") {
      issues.push({
        field: "externalReference",
        rule: "must be a non-card receipt or transfer reference of at most 120 characters",
      });
    } else {
      const trimmed = command.externalReference.trim();
      if (
        codePointLength(trimmed) > MAX_REFERENCE_CHARACTERS ||
        CONTROL_CHARACTERS.test(trimmed)
      ) {
        issues.push({
          field: "externalReference",
          rule: "must be a non-card receipt or transfer reference of at most 120 characters",
        });
      } else {
        externalReference = trimmed.length === 0 ? null : trimmed;
      }
    }
  }

  const submissionKey = isRoomUuid(command.submissionKey)
    ? command.submissionKey.toLowerCase()
    : null;
  if (submissionKey === null) {
    issues.push({
      field: "submissionKey",
      rule: "must be the key issued with the payment form",
    });
  }

  if (issues.length > 0 || amount === null || amount.minorUnits <= 0) {
    throw new PaymentValidationError(issues);
  }

  return {
    amount,
    method: method as PaymentMethod,
    externalReference,
    submissionKey: submissionKey as string,
    confirmDuplicate: isRoomUuid(command.confirmDuplicate)
      ? command.confirmDuplicate.toLowerCase()
      : null,
  };
}

function storedMoney(value: unknown, label: string): ExactMoney {
  // Stored totals and charges are DECIMAL(12,2), wider than the per-payment
  // and nightly-rate limit that parseExactRoomRate enforces.
  const parsed = parseExactMoney(
    typeof value === "string" ? value : String(value),
  );

  if (parsed === null) {
    throw new Error(`A stored ${label} is not an exact decimal value.`);
  }

  return parsed;
}

function formatMinorUnits(minorUnits: number): string {
  if (!Number.isSafeInteger(minorUnits) || minorUnits < 0) {
    throw new Error("The payment balance is outside the safe range.");
  }

  const major = Math.floor(minorUnits / 100);
  const fraction = String(minorUnits % 100).padStart(2, "0");
  return `${major}.${fraction}`;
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
 * Offline manual payment registration and exact balance projection.
 *
 * Every recorded Payment is money already received outside the application.
 * The service never updates or deletes Payments, contacts a gateway, charges
 * a card, initiates or verifies a transfer, accepts online payment status, or
 * creates a refund. Payment creation locks only the Booking row so concurrent
 * registrations serialize their balance checks and append-only inserts.
 */
@Injectable()
export class PaymentService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @InjectRepository(Payment)
    private readonly payments: Repository<Payment>,
    @InjectRepository(Booking)
    private readonly bookings: Repository<Booking>,
    private readonly audit: AuditService,
    @Inject(SERVER_CLOCK)
    private readonly serverClock: ServerClock,
  ) {}

  async recordPayment(
    bookingId: string,
    command: RecordPaymentCommand,
    actorContext: PaymentActorContext,
  ): Promise<Payment> {
    const id = requireBookingId(bookingId);
    const validated = validatePaymentCommand(command);
    const actor = resolveActor(actorContext);
    const sourceIp = resolveSourceIp(actorContext);
    const now = this.serverClock.now();

    const record = async (
      manager: EntityManager,
      booking: Booking,
    ): Promise<Payment> => {
      // Checked before the balance, so repeating the payment that settled the
      // booking returns it rather than reporting that nothing is owed. The
      // Booking lock is already held, so an earlier submit has committed.
      const original = await manager.findOne(Payment, {
        where: { submissionKey: validated.submissionKey },
      });
      if (original !== null) {
        if (
          original.bookingId !== booking.id ||
          original.amount !== validated.amount.normalized ||
          original.method !== validated.method ||
          original.externalReference !== validated.externalReference
        ) {
          throw new PaymentSubmissionReusedError();
        }
        return original;
      }

      const paidMinor = await this.sumPaymentMinorUnits(manager, id);
      const effectiveChargeMinor = this.effectiveChargeMinorUnits(booking);
      const outstandingMinor = Math.max(
        effectiveChargeMinor - paidMinor,
        0,
      );

      if (outstandingMinor <= 0) {
        throw new PaymentNoBalanceError();
      }

      if (validated.amount.minorUnits > outstandingMinor) {
        throw new PaymentBalanceExceededError();
      }

      // Checked under the Booking lock, so two tabs cannot both pass. The
      // confirmation names one earlier payment; a newer one warns again.
      const similar = await manager.findOne(Payment, {
        where: {
          bookingId: booking.id,
          amount: validated.amount.normalized,
          method: validated.method,
          paidAt: MoreThanOrEqual(
            new Date(now.getTime() - DUPLICATE_WARNING_MINUTES * 60_000),
          ),
        },
        order: { paidAt: "DESC", id: "DESC" },
      });
      if (similar !== null && similar.id !== validated.confirmDuplicate) {
        throw new PossibleDuplicatePaymentError(similar);
      }

      const payment = new Payment();
      payment.id = randomUUID();
      payment.bookingId = booking.id;
      payment.amount = validated.amount.normalized;
      payment.currencyCode = booking.currencyCode;
      payment.method = validated.method;
      payment.externalReference = validated.externalReference;
      payment.submissionKey = validated.submissionKey;
      payment.paidAt = new Date(now.getTime());
      payment.receivedByStaffAccountId = actor.staffAccountId;
      payment.createdAt = new Date(now.getTime());

      await manager.save(payment);

      await this.audit.record(
        {
          action: AuditAction.PaymentRecorded,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            bookingId: booking.id,
            paymentId: payment.id,
            changedFields: ["payment"],
          },
        },
        manager,
      );

      return payment;
    };

    try {
      return await this.runWithBookingLock(id, record);
    } catch (error) {
      // Two bookings share no lock, so the unique index settles that race.
      if (isDuplicateSubmissionKey(error)) {
        throw new PaymentSubmissionReusedError();
      }
      throw error;
    }
  }

  /**
   * Records money received while booking, inside the booking's own
   * transaction. Rooms are booked separately, so the amount fills the first
   * booking's total, then the next.
   */
  async recordAdvance(
    manager: EntityManager,
    bookings: readonly Booking[],
    advance: { readonly amount: string; readonly method: PaymentMethod },
    actorContext: PaymentActorContext,
  ): Promise<void> {
    const actor = resolveActor(actorContext);
    const sourceIp = resolveSourceIp(actorContext);
    const now = this.serverClock.now();
    let remaining = storedMoney(advance.amount, "advance amount").minorUnits;
    const total = bookings.reduce((sum, booking) => sum + this.effectiveChargeMinorUnits(booking), 0);
    if (remaining > total) {
      throw new PaymentValidationError([
        { field: "advanceAmount", rule: "The payment is more than the total." },
      ]);
    }

    for (const booking of bookings) {
      const share = Math.min(remaining, this.effectiveChargeMinorUnits(booking));
      if (share <= 0) {
        continue;
      }
      remaining -= share;

      const payment = new Payment();
      payment.id = randomUUID();
      payment.bookingId = booking.id;
      payment.amount = formatMinorUnits(share);
      payment.currencyCode = booking.currencyCode;
      payment.method = advance.method;
      payment.externalReference = null;
      // A repeated booking fails on the room overlap before reaching here.
      payment.submissionKey = randomUUID();
      payment.paidAt = new Date(now.getTime());
      payment.receivedByStaffAccountId = actor.staffAccountId;
      payment.createdAt = new Date(now.getTime());
      await manager.save(payment);

      await this.audit.record(
        {
          action: AuditAction.PaymentRecorded,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: { bookingId: booking.id, paymentId: payment.id, changedFields: ["payment"] },
        },
        manager,
      );
    }
  }

  async balanceFor(bookingId: string): Promise<PaymentBalanceProjection> {
    const id = requireBookingId(bookingId);
    const projections = await this.projectBalances([id]);

    if (projections.length === 0) {
      throw new PaymentBookingNotFoundError();
    }

    return projections[0];
  }

  /**
   * Read-only, append-only Payment history for one Booking, oldest first.
   * Throws when the Booking does not exist.
   */
  async history(bookingId: string): Promise<Payment[]> {
    const id = requireBookingId(bookingId);
    const exists = await this.bookings.count({ where: { id } });

    if (exists === 0) {
      throw new PaymentBookingNotFoundError();
    }

    return this.payments.find({
      where: { bookingId: id },
      order: { paidAt: "ASC", createdAt: "ASC", id: "ASC" },
    });
  }

  async projectBalances(
    bookingIds: readonly string[],
  ): Promise<PaymentBalanceProjection[]> {
    if (!Array.isArray(bookingIds)) {
      throw new PaymentValidationError([
        { field: "bookingIds", rule: "must be a list of booking identifiers" },
      ]);
    }

    const ids = [
      ...new Set(bookingIds.map((bookingId) => requireBookingId(bookingId))),
    ];

    if (ids.length === 0) {
      return [];
    }

    const bookings = await this.bookings.find({
      where: { id: In(ids) },
      select: {
        id: true,
        currencyCode: true,
        status: true,
        accommodationTotal: true,
        assessedCancellationCharge: true,
      },
    });

    if (bookings.length !== ids.length) {
      throw new PaymentBookingNotFoundError();
    }

    const paymentRows = await this.payments.find({
      where: { bookingId: In(ids) },
      select: { bookingId: true, amount: true },
    });

    const paidByBooking = new Map<string, number>();
    for (const row of paymentRows) {
      const amount = storedMoney(row.amount, "payment amount").minorUnits;
      const previous = paidByBooking.get(row.bookingId) ?? 0;
      const total = previous + amount;

      if (!Number.isSafeInteger(total)) {
        throw new Error("The payment total is outside the safe range.");
      }

      paidByBooking.set(row.bookingId, total);
    }

    const bookingsById = new Map(bookings.map((booking) => [booking.id, booking]));

    return ids.map((id) => {
      const booking = bookingsById.get(id);
      if (booking === undefined) {
        throw new PaymentBookingNotFoundError();
      }

      return this.projectBalance(booking, paidByBooking.get(id) ?? 0);
    });
  }

  /**
   * Projects the balance of a Booking-shaped value using the Payments read
   * through `manager`. The supplied totals may differ from the stored row,
   * which lets a modification review show the balance that would result from
   * a proposed accommodation total without writing anything.
   */
  async projectBalanceWithin(
    manager: EntityManager,
    booking: BalanceBooking,
  ): Promise<PaymentBalanceProjection> {
    const paidMinor = await this.sumPaymentMinorUnits(manager, booking.id);

    return this.projectBalance(booking, paidMinor);
  }

  private async runWithBookingLock<T>(
    bookingId: string,
    operation: (
      manager: EntityManager,
      booking: Booking,
    ) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.dataSource.transaction(async (manager) => {
          const booking = await manager.findOne(Booking, {
            where: { id: bookingId },
            lock: { mode: "pessimistic_write" },
          });

          if (booking === null) {
            throw new PaymentBookingNotFoundError();
          }

          return operation(manager, booking);
        });
      } catch (error) {
        if (!isRetryableLockError(error)) {
          throw error;
        }

        if (attempt >= PAYMENT_LOCK_ATTEMPTS) {
          throw new PaymentLockConflictError();
        }
      }
    }
  }

  private async sumPaymentMinorUnits(
    manager: EntityManager,
    bookingId: string,
  ): Promise<number> {
    const rows = await manager.find(Payment, {
      where: { bookingId },
      select: { amount: true },
    });

    let total = 0;
    for (const row of rows) {
      total += storedMoney(row.amount, "payment amount").minorUnits;

      if (!Number.isSafeInteger(total)) {
        throw new Error("The payment total is outside the safe range.");
      }
    }

    return total;
  }

  private effectiveChargeMinorUnits(booking: BalanceBooking): number {
    if (booking.status === "cancelled" || booking.status === "no_show") {
      return storedMoney(
        booking.assessedCancellationCharge ?? "0.00",
        "assessed cancellation charge",
      ).minorUnits;
    }

    return storedMoney(
      booking.accommodationTotal,
      "accommodation total",
    ).minorUnits;
  }

  private projectBalance(
    booking: BalanceBooking,
    paidMinor: number,
  ): PaymentBalanceProjection {
    const effectiveChargeMinor = this.effectiveChargeMinorUnits(booking);
    const outstandingMinor = Math.max(effectiveChargeMinor - paidMinor, 0);
    const overpaymentMinor = Math.max(paidMinor - effectiveChargeMinor, 0);
    const paymentTotal = formatMinorUnits(paidMinor);

    return Object.freeze({
      bookingId: booking.id,
      currencyCode: booking.currencyCode,
      paymentTotal,
      paidTotal: paymentTotal,
      effectiveCharge: formatMinorUnits(effectiveChargeMinor),
      outstandingBalance: formatMinorUnits(outstandingMinor),
      overpaymentAmount: formatMinorUnits(overpaymentMinor),
    });
  }
}

export { PaymentService as PaymentsService };
