import { MigrationInterface, QueryRunner } from "typeorm";

const TABLE_OPTIONS =
  "ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_unicode_ci";

/**
 * Additive Phase 2 payments migration.
 *
 * Creates only the append-only `payments` register, its booking/paid-at
 * index, and its restrictive foreign keys. It does not alter, drop,
 * truncate, rename, or mutate any existing table or row.
 */
export class Phase2Payments1798267582682 implements MigrationInterface {
  name = "Phase2Payments1798267582682";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`payments\` (
        \`id\` CHAR(36) NOT NULL,
        \`booking_id\` CHAR(36) NOT NULL,
        \`amount\` DECIMAL(12,2) NOT NULL,
        \`currency_code\` CHAR(3) NOT NULL,
        \`method\` ENUM('cash','card_recorded','bank_transfer','other') NOT NULL,
        \`external_reference\` VARCHAR(120) NULL,
        \`paid_at\` DATETIME(3) NOT NULL,
        \`received_by_staff_account_id\` CHAR(36) NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        KEY \`IDX_payments_booking_paid_at\` (\`booking_id\`, \`paid_at\`),
        CONSTRAINT \`FK_payments_booking_id\`
          FOREIGN KEY (\`booking_id\`) REFERENCES \`bookings\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT \`FK_payments_received_by_staff_account_id\`
          FOREIGN KEY (\`received_by_staff_account_id\`)
          REFERENCES \`staff_accounts\` (\`id\`)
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
