import { MigrationInterface, QueryRunner } from "typeorm";

const TABLE_OPTIONS =
  "ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_unicode_ci";

/**
 * Additive Phase 2 availability foundation migration.
 *
 * Creates only `property_settings`, `bookings`, `booking_nightly_rates`,
 * their indexes, and their restrictive foreign keys, then seeds the
 * singleton INR/Asia/Kolkata settings row. It does not alter, drop,
 * truncate, rename, or mutate any existing table or row.
 *
 * Requirements: 1.2, 1.3, 1.4, 4.1, 6.1, 6.4, 6.11, 8.3, 10.3.
 */
export class Phase2AvailabilityFoundation1798267582681
  implements MigrationInterface
{
  name = "Phase2AvailabilityFoundation1798267582681";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`property_settings\` (
        \`id\` TINYINT NOT NULL,
        \`currency_code\` CHAR(3) NOT NULL DEFAULT 'INR',
        \`business_timezone\` VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
        \`updated_at\` DATETIME(3) NOT NULL,
        PRIMARY KEY (\`id\`)
      ) ${TABLE_OPTIONS}
    `);

    await queryRunner.query(`
      CREATE TABLE \`bookings\` (
        \`id\` CHAR(36) NOT NULL,
        \`booking_reference\` VARCHAR(24) NOT NULL,
        \`guest_id\` CHAR(36) NOT NULL,
        \`room_id\` CHAR(36) NOT NULL,
        \`arrival_date\` DATE NOT NULL,
        \`departure_date\` DATE NOT NULL,
        \`adult_count\` SMALLINT UNSIGNED NOT NULL,
        \`child_count\` SMALLINT UNSIGNED NOT NULL,
        \`status\` ENUM('confirmed','checked_in','checked_out','cancelled','no_show') NOT NULL,
        \`currency_code\` CHAR(3) NOT NULL,
        \`accommodation_total\` DECIMAL(12,2) NOT NULL,
        \`cancellation_policy_id\` CHAR(36) NULL,
        \`cancellation_policy_name\` VARCHAR(80) NOT NULL,
        \`cancellation_cutoff_days\` SMALLINT UNSIGNED NOT NULL,
        \`cancellation_charge_type\` ENUM('none','fixed','percent') NOT NULL,
        \`cancellation_charge_value\` DECIMAL(12,2) NOT NULL,
        \`assessed_cancellation_charge\` DECIMAL(12,2) NULL,
        \`booked_at\` DATETIME(3) NOT NULL,
        \`checked_in_at\` DATETIME(3) NULL,
        \`checked_out_at\` DATETIME(3) NULL,
        \`cancelled_at\` DATETIME(3) NULL,
        \`no_show_at\` DATETIME(3) NULL,
        \`created_by_staff_account_id\` CHAR(36) NOT NULL,
        \`updated_by_staff_account_id\` CHAR(36) NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL,
        \`updated_at\` DATETIME(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_bookings_booking_reference\` (\`booking_reference\`),
        KEY \`IDX_bookings_room_status_dates\` (
          \`room_id\`, \`status\`, \`arrival_date\`, \`departure_date\`
        ),
        KEY \`IDX_bookings_guest_arrival\` (\`guest_id\`, \`arrival_date\`),
        KEY \`IDX_bookings_status_arrival\` (\`status\`, \`arrival_date\`),
        KEY \`IDX_bookings_created_by\` (\`created_by_staff_account_id\`),
        CONSTRAINT \`FK_bookings_guest_id\`
          FOREIGN KEY (\`guest_id\`) REFERENCES \`guests\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT \`FK_bookings_room_id\`
          FOREIGN KEY (\`room_id\`) REFERENCES \`rooms\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT \`FK_bookings_cancellation_policy_id\`
          FOREIGN KEY (\`cancellation_policy_id\`)
          REFERENCES \`cancellation_policies\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT \`FK_bookings_created_by_staff_account_id\`
          FOREIGN KEY (\`created_by_staff_account_id\`)
          REFERENCES \`staff_accounts\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT \`FK_bookings_updated_by_staff_account_id\`
          FOREIGN KEY (\`updated_by_staff_account_id\`)
          REFERENCES \`staff_accounts\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE RESTRICT
      ) ${TABLE_OPTIONS}
    `);

    await queryRunner.query(`
      CREATE TABLE \`booking_nightly_rates\` (
        \`booking_id\` CHAR(36) NOT NULL,
        \`stay_date\` DATE NOT NULL,
        \`nightly_rate\` DECIMAL(12,2) NOT NULL,
        PRIMARY KEY (\`booking_id\`, \`stay_date\`),
        CONSTRAINT \`FK_booking_nightly_rates_booking_id\`
          FOREIGN KEY (\`booking_id\`) REFERENCES \`bookings\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE RESTRICT
      ) ${TABLE_OPTIONS}
    `);

    await queryRunner.query(
      `INSERT INTO \`property_settings\` (
        \`id\`, \`currency_code\`, \`business_timezone\`, \`updated_at\`
      ) VALUES (1, 'INR', 'Asia/Kolkata', UTC_TIMESTAMP(3))`,
    );
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Phase 2 rollback is intentionally manual. The additive migration never
    // removes tables or rows automatically; an operator must review and back
    // up the schema before any cleanup.
  }
}
