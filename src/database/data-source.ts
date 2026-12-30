import { readFileSync } from "node:fs";

import {
  DataSource,
  DataSourceOptions,
  EntitySchema,
  MigrationInterface,
} from "typeorm";

import { AuditEvent } from "../audit/audit-event.entity";
import {
  LoginAttemptRecord,
} from "../auth/login-attempt-record.entity";
import {
  LoginRateLimitBucket,
} from "../auth/login-rate-limit-bucket.entity";
import { SessionRecord } from "../auth/session-record.entity";
import { ApplicationBootstrapState } from "../cli/application-bootstrap-state.entity";
import { BookingNightlyRate } from "../bookings/booking-nightly-rate.entity";
import { Booking } from "../bookings/booking.entity";
import { CancellationPolicy } from "../cancellation-policies/cancellation-policy.entity";
import { AppConfig } from "../config/app-config";
import { loadValidatedEnvironment } from "../config/env.validation";
import { Guest } from "../guests/guest.entity";
import { GuestPreference } from "../guests/guest-preference.entity";
import { PropertySettings } from "../property/property-settings.entity";
import { Payment } from "../payments/payment.entity";
import { BookingFoodNote } from "../bookings/booking-food-note.entity";
import { RoomPriceOverride } from "../rooms/room-price-override.entity";
import { Room } from "../rooms/room.entity";
import { StaffAccount } from "../staff/staff-account.entity";
import { Phase1Foundation1798267582675 } from "./migrations/Phase1Foundation1798267582675";
import { Phase2RoomManagement1798267582676 } from "./migrations/Phase2RoomManagement1798267582676";
import { Phase2RoomPricing1798267582677 } from "./migrations/Phase2RoomPricing1798267582677";
import { Phase2CancellationPolicies1798267582678 } from "./migrations/Phase2CancellationPolicies1798267582678";
import { Phase2Guests1798267582679 } from "./migrations/Phase2Guests1798267582679";
import { Phase2GuestPreferences1798267582680 } from "./migrations/Phase2GuestPreferences1798267582680";
import { Phase2AvailabilityFoundation1798267582681 } from "./migrations/Phase2AvailabilityFoundation1798267582681";
import { Phase2Payments1798267582682 } from "./migrations/Phase2Payments1798267582682";
import { Phase2FoodOrderNotes1798267582683 } from "./migrations/Phase2FoodOrderNotes1798267582683";
import { HotelDetails1798267582684 } from "./migrations/HotelDetails1798267582684";
import { RoomTax1798267582685 } from "./migrations/RoomTax1798267582685";
import { PaymentSubmissionKey1798267582686 } from "./migrations/PaymentSubmissionKey1798267582686";
import { AgreedPriceAndUpi1798267582687 } from "./migrations/AgreedPriceAndUpi1798267582687";
import { ImmutableInvoices1798267582688 } from "./migrations/ImmutableInvoices1798267582688";
import { AccommodationSac1798267582689 } from "./migrations/AccommodationSac1798267582689";
import { IssuedInvoice } from "../billing/invoice.entity";
import { InvoiceBooking } from "../billing/invoice-booking.entity";
import { InvoiceFyCounter } from "../billing/invoice-counter.entity";

/**
 * Shared MySQL defaults for the data source and for the explicit Phase 1
 * migration/table definitions.
 *
 * TypeORM has no connection-level table-engine option. InnoDB is applied by
 * the additive migration's table definitions, while the connection itself
 * uses MySQL with the utf8mb4 character set and UTC date handling.
 */
export const DATABASE_ENGINE = "InnoDB";
export const DATABASE_CHARSET = "utf8mb4";
export const DATABASE_COLLATION = "utf8mb4_unicode_ci";
export const DATABASE_TIMEZONE = "Z";

/**
 * Explicit migration registry.
 *
 * Migrations must be registered here as class references. Runtime glob
 * discovery is intentionally not used so the schema can only change through
 * reviewed, versioned migration classes.
 */
export type MigrationClass = new () => MigrationInterface;

export const registeredMigrations: MigrationClass[] = [
  Phase1Foundation1798267582675,
  Phase2RoomManagement1798267582676,
  Phase2RoomPricing1798267582677,
  Phase2CancellationPolicies1798267582678,
  Phase2Guests1798267582679,
  Phase2GuestPreferences1798267582680,
  Phase2AvailabilityFoundation1798267582681,
  Phase2Payments1798267582682,
  Phase2FoodOrderNotes1798267582683,
  HotelDetails1798267582684,
  RoomTax1798267582685,
  PaymentSubmissionKey1798267582686,
  AgreedPriceAndUpi1798267582687,
  ImmutableInvoices1798267582688,
  AccommodationSac1798267582689,
];

/**
 * Explicit entity registry.
 *
 * Task 3.2 registers the Phase 1 entity classes here. No entity directory
 * glob or runtime schema discovery is configured.
 */
export const registeredEntities: Array<Function | EntitySchema> = [
  StaffAccount,
  SessionRecord,
  LoginAttemptRecord,
  LoginRateLimitBucket,
  AuditEvent,
  ApplicationBootstrapState,
  Room,
  RoomPriceOverride,
  CancellationPolicy,
  Guest,
  GuestPreference,
  PropertySettings,
  Booking,
  BookingNightlyRate,
  Payment,
  BookingFoodNote,
  IssuedInvoice,
  InvoiceBooking,
  InvoiceFyCounter,
];

/**
 * TLS settings for the MySQL connection. TLS also lets the driver complete
 * caching_sha2_password authentication after the server restarts.
 */
function sslOptions(database: AppConfig["database"]) {
  const mode = database.sslMode ?? "disabled";

  if (mode === "disabled") {
    return undefined;
  }
  if (mode === "required") {
    return { rejectUnauthorized: false };
  }

  const ca =
    database.sslCaCert ??
    (database.sslCaPath === undefined
      ? undefined
      : readFileSync(database.sslCaPath, "utf8"));

  return {
    ...(ca === undefined ? {} : { ca }),
    rejectUnauthorized: true,
    verifyIdentity: mode === "verify_identity",
  };
}

/**
 * Builds the one TypeORM configuration shared by HTTP, the migration CLI,
 * and the bootstrap CLI.
 *
 * The configuration is independent of NODE_ENV: schema synchronization and
 * automatic migration execution are always disabled, and repositories use
 * TypeORM's parameterized query/find-option APIs rather than interpolated
 * request values.
 */
export function createDataSourceOptions(config: AppConfig): DataSourceOptions {
  return {
    type: "mysql",
    host: config.database.host,
    port: config.database.port,
    username: config.database.username,
    password: config.database.password,
    database: config.database.database,
    ssl: sslOptions(config.database),
    charset: DATABASE_CHARSET,
    timezone: DATABASE_TIMEZONE,
    synchronize: false,
    migrationsRun: false,
    // Record each successful migration before starting the next one. A
    // failure stops the run with the failed migration unrecorded while
    // preserving records for migrations that already completed.
    migrationsTransactionMode: "each",
    entities: [...registeredEntities],
    migrations: [...registeredMigrations],
    logging: false,
  };
}

/** Creates a data source from an already validated AppConfig. */
export function createDataSource(config: AppConfig): DataSource {
  return new DataSource(createDataSourceOptions(config));
}

/**
 * Safe startup failure for MySQL connectivity.
 *
 * The original driver error is deliberately discarded. Driver messages and
 * stacks can contain connection settings, including the configured password,
 * and HTTP startup must report only a fixed operator-safe diagnostic.
 */
export class DatabaseConnectionError extends Error {
  /** `code` is the driver's error code, such as a TLS or access failure. */
  constructor(code?: unknown) {
    super(
      "Database connection failed. Verify MySQL availability and the configured DB_HOST, DB_PORT, DB_NAME, DB_USERNAME, and DB_PASSWORD settings." +
        (typeof code === "string" && /^[A-Z0-9_]+$/.test(code)
          ? ` Error code: ${code}`
          : ""),
    );
    this.name = "DatabaseConnectionError";
  }
}

/**
 * Initializes a data source and converts any driver failure into the safe
 * startup error. The supplied data source is the same instance the caller
 * will use for repositories, so connectivity is verified once without a
 * second throwaway connection.
 */
export async function initializeDataSource(
  dataSource: DataSource,
): Promise<DataSource> {
  try {
    if (!dataSource.isInitialized) {
      await dataSource.initialize();
    }

    return dataSource;
  } catch (error) {
    // Do not retain or attach the driver error: it may include credentials.
    // Only its fixed code is reported, which tells TLS and login faults apart.
    throw new DatabaseConnectionError((error as { code?: unknown })?.code);
  }
}

/** Creates and initializes the shared data source from validated config. */
export async function createInitializedDataSource(
  config: AppConfig,
): Promise<DataSource> {
  return initializeDataSource(createDataSource(config));
}

/**
 * Creates the CLI data source from the same validated environment used by
 * the HTTP process. The migration CLI loads this file's default export.
 */
export function createDataSourceFromEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): DataSource {
  return createDataSource(loadValidatedEnvironment(env).config);
}

/**
 * The migration CLI entry point lives in data-source.cli.ts so importing this
 * shared configuration never reads or validates the process environment.
 * HTTP and bootstrap consumers use createDataSourceOptions or
 * createDataSourceFromEnvironment directly.
 */