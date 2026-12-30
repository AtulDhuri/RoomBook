import { DataSource, EntityMetadata } from "typeorm";

import { AuditEvent } from "../../../src/audit/audit-event.entity";
import {
  LoginAttemptRecord,
} from "../../../src/auth/login-attempt-record.entity";
import {
  LoginRateLimitBucket,
} from "../../../src/auth/login-rate-limit-bucket.entity";
import {
  SessionRecord,
} from "../../../src/auth/session-record.entity";
import {
  ApplicationBootstrapState,
} from "../../../src/cli/application-bootstrap-state.entity";
import {
  registeredEntities,
} from "../../../src/database/data-source";
import { Room } from "../../../src/rooms/room.entity";
import { StaffAccount } from "../../../src/staff/staff-account.entity";

import { RoomPriceOverride } from "../../../src/rooms/room-price-override.entity";
import { CancellationPolicy } from "../../../src/cancellation-policies/cancellation-policy.entity";
import { Guest } from "../../../src/guests/guest.entity";
import { GuestPreference } from "../../../src/guests/guest-preference.entity";
import { PropertySettings } from "../../../src/property/property-settings.entity";
import { Booking } from "../../../src/bookings/booking.entity";
import { BookingNightlyRate } from "../../../src/bookings/booking-nightly-rate.entity";
import { Payment } from "../../../src/payments/payment.entity";
import { BookingFoodNote } from "../../../src/bookings/booking-food-note.entity";
import { IssuedInvoice } from "../../../src/billing/invoice.entity";
import { InvoiceBooking } from "../../../src/billing/invoice-booking.entity";
import { InvoiceFyCounter } from "../../../src/billing/invoice-counter.entity";

describe("Phase 1 and Phase 2 persistence entity metadata", () => {
  let dataSource: DataSource;
  let metadataByTable: Map<string, EntityMetadata>;

  beforeAll(async () => {
    dataSource = new DataSource({
      type: "mysql",
      database: "entity_metadata_test",
      entities: [...registeredEntities],
    });

    await (
      dataSource as unknown as {
        buildMetadatas(): Promise<void>;
      }
    ).buildMetadatas();

    metadataByTable = new Map(
      dataSource.entityMetadatas.map((metadata) => [
        metadata.tableName,
        metadata,
      ]),
    );
  });

  it("registers the Phase 1 and Phase 2 entities", () => {
    expect(registeredEntities).toEqual([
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
    ]);
    expect([...metadataByTable.keys()].sort()).toEqual([
      "application_bootstrap_state",
      "audit_events",
      "booking_food_notes",
      "booking_nightly_rates",
      "bookings",
      "cancellation_policies",
      "guest_preferences",
      "guests",
      "invoice_bookings",
      "invoice_fy_counters",
      "issued_invoices",
      "login_attempt_records",
      "login_rate_limit_buckets",
      "payments",
      "property_settings",
      "room_price_overrides",
      "rooms",
      "session_records",
      "staff_accounts",
    ]);
  });

  it("uses the design's columns, UUID keys, and enum domains", () => {
    const expectedColumns: Record<string, string[]> = {
      staff_accounts: [
        "id",
        "login_identifier",
        "login_display",
        "display_name",
        "password_hash",
        "role",
        "is_active",
        "must_change_password",
        "created_at",
        "updated_at",
        "password_changed_at",
      ],
      session_records: [
        "id",
        "session_token_hash",
        "public_token_id",
        "csrf_secret",
        "staff_account_id",
        "mode",
        "created_at",
        "last_activity_at",
        "absolute_expires_at",
        "revoked_at",
        "revocation_reason",
      ],
      login_attempt_records: [
        "id",
        "normalized_login",
        "source_ip",
        "attempted_at",
      ],
      login_rate_limit_buckets: [
        "id",
        "scope",
        "scope_key_hash",
        "blocked_until",
        "updated_at",
      ],
      audit_events: [
        "id",
        "occurred_at",
        "actor_staff_account_id",
        "actor_login_identifier",
        "source_ip",
        "action",
        "outcome",
        "metadata",
      ],
      application_bootstrap_state: [
        "id",
        "initial_admin_completed_at",
      ],
    };

    for (const [tableName, expected] of Object.entries(expectedColumns)) {
      const metadata = metadataByTable.get(tableName);
      expect(metadata).toBeDefined();
      expect(metadata!.columns.map((column) => column.databaseName)).toEqual(
        expected,
      );
    }

    const staffId = metadataByTable
      .get("staff_accounts")!
      .columns.find((column) => column.databaseName === "id")!;
    expect(staffId.type).toBe("char");
    expect(staffId.length).toBe("36");

    const sessionId = metadataByTable
      .get("session_records")!
      .columns.find((column) => column.databaseName === "id")!;
    expect(sessionId.type).toBe("char");
    expect(sessionId.length).toBe("36");

    for (const tableName of [
      "audit_events",
      "login_attempt_records",
      "login_rate_limit_buckets",
    ]) {
      const id = metadataByTable
        .get(tableName)!
        .columns.find((column) => column.databaseName === "id")!;
      expect(id.type).toBe("bigint");
      expect(id.unsigned).toBe(true);
      expect(id.generationStrategy).toBe("increment");
    }

    expect(
      metadataByTable
        .get("staff_accounts")!
        .columns.find((column) => column.databaseName === "role")!.enum,
    ).toEqual(["Admin", "Staff"]);
    expect(
      metadataByTable
        .get("session_records")!
        .columns.find((column) => column.databaseName === "mode")!.enum,
    ).toEqual(["anonymous", "authenticated", "restricted"]);
    expect(
      metadataByTable
        .get("login_rate_limit_buckets")!
        .columns.find((column) => column.databaseName === "scope")!.enum,
    ).toEqual(["account_ip", "ip"]);
    expect(
      metadataByTable
        .get("audit_events")!
        .columns.find((column) => column.databaseName === "outcome")!.enum,
    ).toEqual(["success", "failure"]);
  });

  it("uses BINARY(32) key material and DATETIME(3) timestamps", () => {
    const binaryColumns = [
      ["session_records", "session_token_hash"],
      ["session_records", "csrf_secret"],
      ["login_rate_limit_buckets", "scope_key_hash"],
    ] as const;

    for (const [tableName, columnName] of binaryColumns) {
      const column = metadataByTable
        .get(tableName)!
        .columns.find((candidate) => candidate.databaseName === columnName)!;
      expect(column.type).toBe("binary");
      expect(column.length).toBe("32");
    }

    for (const metadata of metadataByTable.values()) {
      for (const column of metadata.columns) {
        if (column.type === "datetime") {
          expect(column.precision).toBe(3);
        }
      }
    }
  });

  it("defines the design's unique indexes and restrictive foreign keys", () => {
    const uniqueIndexes = (tableName: string): string[] =>
      metadataByTable
        .get(tableName)!
        .indices.filter((index) => index.isUnique)
        .map(
          (index) =>
            `${index.name}:${index.columns
              .map((column) => column.databaseName)
              .join(",")}`,
        )
        .sort();

    expect(uniqueIndexes("staff_accounts")).toEqual([
      "UQ_staff_accounts_login_identifier:login_identifier",
    ]);
    expect(uniqueIndexes("session_records")).toEqual([
      "UQ_session_records_public_token_id:public_token_id",
      "UQ_session_records_session_token_hash:session_token_hash",
    ]);
    expect(uniqueIndexes("login_rate_limit_buckets")).toEqual([
      "UQ_login_rate_limit_buckets_scope_scope_key_hash:scope,scope_key_hash",
    ]);

    for (const [tableName, columnName] of [
      ["session_records", "staff_account_id"],
      ["audit_events", "actor_staff_account_id"],
    ] as const) {
      const foreignKey = metadataByTable
        .get(tableName)!
        .foreignKeys.find(
          (candidate) =>
            candidate.columnNames.length === 1 &&
            candidate.columnNames[0] === columnName,
        );
      expect(foreignKey).toBeDefined();
      expect(foreignKey!.referencedTablePath).toBe("staff_accounts");
      expect(foreignKey!.onDelete).toBe("RESTRICT");
    }
  });

  it("defines the login-attempt and audit-filter indexes", () => {
    const indexedColumns = (tableName: string): string[] =>
      metadataByTable
        .get(tableName)!
        .indices.map((index) =>
          index.columns.map((column) => column.databaseName).join(","),
        )
        .sort();

    expect(indexedColumns("login_attempt_records")).toEqual([
      "normalized_login,source_ip,attempted_at",
      "source_ip,attempted_at",
    ]);

    expect(indexedColumns("audit_events")).toEqual(
      expect.arrayContaining([
        "occurred_at",
        "actor_staff_account_id",
        "actor_login_identifier",
        "action",
        "outcome",
        "occurred_at,actor_staff_account_id",
        "occurred_at,actor_login_identifier",
        "occurred_at,action",
        "occurred_at,outcome",
      ]),
    );
  });
});