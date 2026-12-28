import "reflect-metadata";

import {
  registeredEntities,
  registeredMigrations,
} from "../../../src/database/data-source";
import { Phase1Foundation1798267582675 } from "../../../src/database/migrations/Phase1Foundation1798267582675";
import { Phase2RoomManagement1798267582676 } from "../../../src/database/migrations/Phase2RoomManagement1798267582676";
import { Room } from "../../../src/rooms/room.entity";

describe("Phase 2 Room Management migration", () => {
  it("registers after the Phase 1 migration and adds only Room", () => {
    expect(registeredMigrations).toEqual([
      Phase1Foundation1798267582675,
      Phase2RoomManagement1798267582676,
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