import { MigrationInterface, QueryRunner } from "typeorm";

const TABLE_OPTIONS =
  "ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_unicode_ci";

/**
 * Additive Phase 2 Room Management migration.
 *
 * Creates only the `rooms` table and its two design indexes. It does not
 * alter, drop, truncate, rename, or mutate any Phase 1 table or row, and it
 * creates no other Phase 2 table. A name conflict with an existing database
 * object fails the migration rather than replacing that object.
 *
 * Requirements: 1.3, 1.4, 3.1, 3.2.
 */
export class Phase2RoomManagement1798267582676
  implements MigrationInterface
{
  name = "Phase2RoomManagement1798267582676";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`rooms\` (
        \`id\` CHAR(36) NOT NULL,
        \`room_number\` VARCHAR(20) NOT NULL,
        \`room_type\` VARCHAR(60) NULL,
        \`capacity\` SMALLINT UNSIGNED NOT NULL,
        \`base_nightly_rate\` DECIMAL(12,2) NOT NULL,
        \`is_active\` BOOLEAN NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL,
        \`updated_at\` DATETIME(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_rooms_room_number\` (\`room_number\`),
        KEY \`IDX_rooms_active_number\` (\`is_active\`, \`room_number\`)
      ) ${TABLE_OPTIONS}
    `);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Phase 2 rollback is intentionally manual. The additive migration never
    // removes tables or rows automatically; an operator must review and back
    // up the schema before any cleanup.
  }
}