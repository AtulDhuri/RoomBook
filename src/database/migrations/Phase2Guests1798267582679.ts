import { MigrationInterface, QueryRunner } from "typeorm";

const TABLE_OPTIONS =
  "ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_unicode_ci";

/**
 * Additive Phase 2 Guest Management migration.
 *
 * Creates only the `guests` table and its active/name index. It does not
 * alter, drop, truncate, rename, or mutate any existing table or row, and it
 * creates no other Phase 2 table. A name conflict with an existing database
 * object fails the migration rather than replacing that object.
 *
 * Requirements: 1.2, 1.3, 1.4, 5.1, 5.2.
 */
export class Phase2Guests1798267582679 implements MigrationInterface {
  name = "Phase2Guests1798267582679";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`guests\` (
        \`id\` CHAR(36) NOT NULL,
        \`full_name\` VARCHAR(120) NOT NULL,
        \`phone\` VARCHAR(30) NULL,
        \`email\` VARCHAR(254) NULL,
        \`address\` VARCHAR(500) NULL,
        \`identity_reference\` VARCHAR(120) NULL,
        \`is_active\` BOOLEAN NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL,
        \`updated_at\` DATETIME(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        KEY \`IDX_guests_active_name\` (\`is_active\`, \`full_name\`)
      ) ${TABLE_OPTIONS}
    `);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Phase 2 rollback is intentionally manual. The additive migration never
    // removes tables or rows automatically; an operator must review and back
    // up the schema before any cleanup.
  }
}