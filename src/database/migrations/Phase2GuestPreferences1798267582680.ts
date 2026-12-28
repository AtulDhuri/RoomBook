import { MigrationInterface, QueryRunner } from "typeorm";

const TABLE_OPTIONS =
  "ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_unicode_ci";

/**
 * Additive Phase 2 Guest preference migration.
 *
 * Creates only `guest_preferences`, its Guest ownership index, and the
 * restrictive Guest foreign key. It does not alter, drop, truncate, rename,
 * or mutate any existing table or row.
 *
 * Requirements: 1.2, 1.3, 1.4, 5.5, 5.6, 13.1.
 */
export class Phase2GuestPreferences1798267582680
  implements MigrationInterface
{
  name = "Phase2GuestPreferences1798267582680";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`guest_preferences\` (
        \`id\` CHAR(36) NOT NULL,
        \`guest_id\` CHAR(36) NOT NULL,
        \`category\` ENUM('general','dietary','room','other') NOT NULL,
        \`details\` VARCHAR(1000) NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL,
        \`updated_at\` DATETIME(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        KEY \`IDX_guest_preferences_guest_id\` (\`guest_id\`),
        CONSTRAINT \`FK_guest_preferences_guest_id\`
          FOREIGN KEY (\`guest_id\`) REFERENCES \`guests\` (\`id\`)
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