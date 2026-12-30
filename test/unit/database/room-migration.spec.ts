import "reflect-metadata";

import {
  registeredEntities,
  registeredMigrations,
} from "../../../src/database/data-source";
import { Phase1Foundation1798267582675 } from "../../../src/database/migrations/Phase1Foundation1798267582675";
import { Phase2RoomManagement1798267582676 } from "../../../src/database/migrations/Phase2RoomManagement1798267582676";
import { Room } from "../../../src/rooms/room.entity";

import { Phase2RoomPricing1798267582677 } from "../../../src/database/migrations/Phase2RoomPricing1798267582677";
import { Phase2CancellationPolicies1798267582678 } from "../../../src/database/migrations/Phase2CancellationPolicies1798267582678";
import { Phase2Guests1798267582679 } from "../../../src/database/migrations/Phase2Guests1798267582679";
import { Phase2GuestPreferences1798267582680 } from "../../../src/database/migrations/Phase2GuestPreferences1798267582680";
import { Phase2AvailabilityFoundation1798267582681 } from "../../../src/database/migrations/Phase2AvailabilityFoundation1798267582681";
import { Phase2Payments1798267582682 } from "../../../src/database/migrations/Phase2Payments1798267582682";
import { Phase2FoodOrderNotes1798267582683 } from "../../../src/database/migrations/Phase2FoodOrderNotes1798267582683";

import { HotelDetails1798267582684 } from "../../../src/database/migrations/HotelDetails1798267582684";

import { RoomTax1798267582685 } from "../../../src/database/migrations/RoomTax1798267582685";
import { PaymentSubmissionKey1798267582686 } from "../../../src/database/migrations/PaymentSubmissionKey1798267582686";
import { AgreedPriceAndUpi1798267582687 } from "../../../src/database/migrations/AgreedPriceAndUpi1798267582687";
import { ImmutableInvoices1798267582688 } from "../../../src/database/migrations/ImmutableInvoices1798267582688";
import { AccommodationSac1798267582689 } from "../../../src/database/migrations/AccommodationSac1798267582689";

describe("Phase 2 Room Management migration", () => {
  it("registers Room after the Phase 1 migration, in order", () => {
    expect(registeredMigrations).toEqual([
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
    ]);
    expect(registeredEntities).toContain(Room);
  });

  it("creates only the rooms table with the design indexes", async () => {
    const queries: string[] = [];
    const queryRunner = {
      query: jest.fn(async (sql: string) => {
        queries.push(sql);
      }),
    };

    await new Phase2RoomManagement1798267582676().up(
      queryRunner as never,
    );

    expect(queries).toHaveLength(1);
    const sql = queries[0];
    expect(sql).toMatch(/CREATE TABLE `rooms`/);
    expect(sql).toContain("`id` CHAR(36) NOT NULL");
    expect(sql).toContain("`room_number` VARCHAR(20) NOT NULL");
    expect(sql).toContain("`room_type` VARCHAR(60) NULL");
    expect(sql).toContain("`capacity` SMALLINT UNSIGNED NOT NULL");
    expect(sql).toContain(
      "`base_nightly_rate` DECIMAL(12,2) NOT NULL",
    );
    expect(sql).toContain("`is_active` BOOLEAN NOT NULL");
    expect(sql).toContain("`created_at` DATETIME(3) NOT NULL");
    expect(sql).toContain("`updated_at` DATETIME(3) NOT NULL");
    expect(sql).toContain("UNIQUE KEY `UQ_rooms_room_number`");
    expect(sql).toContain(
      "KEY `IDX_rooms_active_number` (`is_active`, `room_number`)",
    );
    expect(sql).toContain(
      "ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
    );
    expect(sql).not.toMatch(
      /ALTER|DROP|TRUNCATE|RENAME|IF NOT EXISTS/i,
    );
    expect(sql).not.toMatch(
      /`(?:staff_accounts|session_records|login_attempt_records|login_rate_limit_buckets|audit_events|application_bootstrap_state)`/,
    );
  });

  it("leaves rollback manual", async () => {
    const queryRunner = { query: jest.fn() };

    await new Phase2RoomManagement1798267582676().down(
      queryRunner as never,
    );

    expect(queryRunner.query).not.toHaveBeenCalled();
  });
});

describe("Accommodation SAC migration", () => {
  it("adds a required six-digit default without changing invoice history", async () => {
    const queries: string[] = [];
    const queryRunner = { query: jest.fn(async (sql: string) => { queries.push(sql); }) };
    const migration = new AccommodationSac1798267582689();

    await migration.up(queryRunner as never);

    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain("ADD COLUMN `accommodation_sac_code` VARCHAR(6) NOT NULL DEFAULT '996311'");
    expect(queries[0]).not.toMatch(/issued_invoices|UPDATE|DELETE|DROP/i);
  });

  it("leaves rollback manual so issued data is not implicitly changed", async () => {
    const queryRunner = { query: jest.fn() };
    await new AccommodationSac1798267582689().down();
    expect(queryRunner.query).not.toHaveBeenCalled();
  });
});
