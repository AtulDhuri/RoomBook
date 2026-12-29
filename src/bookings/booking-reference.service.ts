import { randomInt } from "node:crypto";

import {
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource, EntityManager } from "typeorm";

import { PropertySettingsService } from "../property/property-settings.service";

export const BOOKING_REFERENCE_MAX_LENGTH = 24;
export const BOOKING_REFERENCE_GENERATION_ATTEMPTS = 5;

const BOOKING_REFERENCE_PREFIX = "BK";
const BOOKING_REFERENCE_SUFFIX_LENGTH = 6;
// Uppercase and unambiguous (no I or O); 24 symbols give about 2^27.5 values.
const BOOKING_REFERENCE_SUFFIX_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";

/** HTTP 503 when a unique readable reference cannot be allocated safely. */
export class BookingReferenceUnavailableError extends ServiceUnavailableException {
  readonly code = "BOOKING_REFERENCE_UNAVAILABLE";

  constructor() {
    super({
      statusCode: 503,
      code: "BOOKING_REFERENCE_UNAVAILABLE",
      message: "A booking reference could not be allocated. Try again.",
    });
    this.name = "BookingReferenceUnavailableError";
  }
}

/** Recognizes MySQL duplicate-key errors, including wrapped driver errors. */
export function isBookingReferenceUniqueViolation(error: unknown): boolean {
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
    candidate.code === "ER_DUP_ENTRY" ||
    candidate.errno === 1062 ||
    candidate.sqlState === "23000"
  ) {
    return true;
  }

  return (
    candidate.driverError !== undefined &&
    candidate.driverError !== error &&
    isBookingReferenceUniqueViolation(candidate.driverError)
  );
}

function randomUppercaseSuffix(length: number): string {
  let suffix = "";

  for (let index = 0; index < length; index += 1) {
    suffix +=
      BOOKING_REFERENCE_SUFFIX_ALPHABET[
        randomInt(BOOKING_REFERENCE_SUFFIX_ALPHABET.length)
      ];
  }

  return suffix;
}

/**
 * Allocates readable Booking_Reference values.
 *
 * The date portion comes only from the server-derived Business_Date supplied
 * by PropertySettingsService. A cryptographically random uppercase suffix
 * makes the value readable without exposing a UUID. Candidate uniqueness is
 * checked through parameterized queries and retried a bounded number of
 * times. UQ_bookings_booking_reference remains the atomic authority, so
 * `withUniqueReference` retries the insert callback on a duplicate-key
 * violation as well.
 */
@Injectable()
export class BookingReferenceService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly propertySettings: PropertySettingsService,
  ) {}

  /** Generates a reference that is not currently present in `bookings`. */
  async generate(manager?: EntityManager): Promise<string> {
    const datePart = await this.businessDatePart(manager);

    for (
      let attempt = 0;
      attempt < BOOKING_REFERENCE_GENERATION_ATTEMPTS;
      attempt += 1
    ) {
      const reference = this.candidate(datePart);

      if (!(await this.isReferenceTaken(reference, manager))) {
        return reference;
      }
    }

    throw new BookingReferenceUnavailableError();
  }

  /** Alias for callers that name the value explicitly. */
  async generateBookingReference(manager?: EntityManager): Promise<string> {
    return this.generate(manager);
  }

  /**
   * Runs a caller-owned insert with a fresh reference, retrying the whole
   * callback only when MySQL reports a duplicate-key violation.
   *
   * The callback must use the supplied reference for the Booking insert; the
   * coordinator still owns transactions and all other booking writes.
   */
  async withUniqueReference<T>(
    operation: (reference: string) => Promise<T>,
    manager?: EntityManager,
  ): Promise<T> {
    const datePart = await this.businessDatePart(manager);

    for (
      let attempt = 0;
      attempt < BOOKING_REFERENCE_GENERATION_ATTEMPTS;
      attempt += 1
    ) {
      try {
        return await operation(this.candidate(datePart));
      } catch (error) {
        if (!isBookingReferenceUniqueViolation(error)) {
          throw error;
        }
      }
    }

    throw new BookingReferenceUnavailableError();
  }

  private async businessDatePart(manager?: EntityManager): Promise<string> {
    const businessDate = await this.propertySettings.getBusinessDate(manager);

    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(businessDate)) {
      throw new BookingReferenceUnavailableError();
    }

    return businessDate.replace(/-/g, "");
  }

  private candidate(datePart: string): string {
    const reference = `${BOOKING_REFERENCE_PREFIX}-${datePart}-${randomUppercaseSuffix(
      BOOKING_REFERENCE_SUFFIX_LENGTH,
    )}`;

    if (reference.length > BOOKING_REFERENCE_MAX_LENGTH) {
      throw new BookingReferenceUnavailableError();
    }

    return reference;
  }

  private async isReferenceTaken(
    reference: string,
    manager?: EntityManager,
  ): Promise<boolean> {
    const executor = manager ?? this.dataSource;
    const rows: unknown[] = await executor.query(
      "SELECT 1 FROM `bookings` WHERE `booking_reference` = ? LIMIT 1",
      [reference],
    );

    return rows.length > 0;
  }
}