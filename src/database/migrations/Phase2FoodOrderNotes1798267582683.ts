import { MigrationInterface, QueryRunner } from "typeorm";

const TABLE_OPTIONS =
  "ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_unicode_ci";

/**
 * Additive Phase 2 Food_Order_Note migration.
 *
 * Creates only the `booking_food_notes` table, its booking/service-date
 * index, and its restrictive foreign keys. The table has no menu, price,
 * quantity, tax, charge, invoice, or Payment column. It does not alter,
 * drop, truncate, rename, or mutate any existing table or row.
 */
export class Phase2FoodOrderNotes1798267582683 implements MigrationInterface {
  name = "Phase2FoodOrderNotes1798267582683";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`booking_food_notes\` (
        \`id\` CHAR(36) NOT NULL,
        \`booking_id\` CHAR(36) NOT NULL,
        \`service_date\` DATE NULL,
        \`note_text\` VARCHAR(1000) NOT NULL,
        \`created_by_staff_account_id\` CHAR(36) NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL,
        \`updated_at\` DATETIME(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        KEY \`IDX_booking_food_notes_booking_date\` (\`booking_id\`, \`service_date\`),
        CONSTRAINT \`FK_booking_food_notes_booking_id\`
          FOREIGN KEY (\`booking_id\`) REFERENCES \`bookings\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT \`FK_booking_food_notes_created_by_staff_account_id\`
          FOREIGN KEY (\`created_by_staff_account_id\`)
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
