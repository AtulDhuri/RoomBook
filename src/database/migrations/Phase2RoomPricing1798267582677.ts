import { MigrationInterface, QueryRunner } from "typeorm";

const TABLE_OPTIONS =
  "ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_unicode_ci";

/**
 * Additive Phase 2 Room Pricing migration.
 *
 * Creates only `room_price_overrides`, its date index, and its restrictive
 * foreign key to `rooms`. It does not alter `rooms`, any Phase 1 table, or
 * create any other Phase 2 table. A name conflict with an existing database
 * object fails the migration rather than replacing that object.
 *
 * Requirements: 1.2, 1.3, 1.4, 4.1, 4.2, 4.3.
 */
export class Phase2RoomPricing1798267582677 implements MigrationInterface {
  name = "Phase2RoomPricing1798267582677";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`room_price_overrides\` (
        \`id\` CHAR(36) NOT NULL,
        \`room_id\` CHAR(36) NOT NULL,
        \`start_date\` DATE NOT NULL,
        \`end_date\` DATE NOT NULL,
        \`nightly_rate\` DECIMAL(12,2) NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL,
        \`updated_at\` DATETIME(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        KEY \`IDX_room_price_overrides_room_dates\` (
          \`room_id\`, \`start_date\`, \`end_date\`
        ),
        CONSTRAINT \`FK_room_price_overrides_room_id\`
          FOREIGN KEY (\`room_id\`) REFERENCES \`rooms\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE RESTRICT
      ) ${TABLE_OPTIONS}
    `);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Phase 2 rollback is intentionally manual. The additive migration never
    // removes tables or rows automatically; an operator must review and back
    // up the schema before any cleanup.
  }
}