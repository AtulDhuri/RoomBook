import { MigrationInterface, QueryRunner } from "typeorm";

/** Adds empty immutable invoice storage. It does not backfill or alter business rows. */
export class ImmutableInvoices1798267582688 implements MigrationInterface {
  name = "ImmutableInvoices1798267582688";
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`invoice_fy_counters\` (
        \`financial_year\` CHAR(7) NOT NULL,
        \`last_sequence\` INT UNSIGNED NOT NULL,
        \`updated_at\` DATETIME(3) NOT NULL,
        PRIMARY KEY (\`financial_year\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await queryRunner.query(`
      CREATE TABLE \`issued_invoices\` (
        \`id\` CHAR(36) NOT NULL,
        \`invoice_number\` VARCHAR(24) NOT NULL,
        \`financial_year\` CHAR(7) NOT NULL,
        \`sequence_number\` INT UNSIGNED NOT NULL,
        \`invoice_date\` DATE NOT NULL,
        \`status\` ENUM('issued') NOT NULL DEFAULT 'issued',
        \`issued_at\` DATETIME(3) NOT NULL,
        \`currency_code\` CHAR(3) NOT NULL,
        \`taxable_total\` DECIMAL(12,2) NOT NULL,
        \`cgst_total\` DECIMAL(12,2) NOT NULL,
        \`sgst_total\` DECIMAL(12,2) NOT NULL,
        \`igst_total\` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
        \`tax_total\` DECIMAL(12,2) NOT NULL,
        \`grand_total\` DECIMAL(12,2) NOT NULL,
        \`paid_at_issue\` DECIMAL(12,2) NOT NULL,
        \`outstanding_at_issue\` DECIMAL(12,2) NOT NULL,
        \`snapshot\` JSON NOT NULL,
        \`issued_by_staff_account_id\` CHAR(36) NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_issued_invoices_number\` (\`invoice_number\`),
        UNIQUE KEY \`UQ_issued_invoices_fy_sequence\` (\`financial_year\`,\`sequence_number\`),
        KEY \`IDX_issued_invoices_date_number\` (\`invoice_date\`,\`invoice_number\`),
        CONSTRAINT \`FK_issued_invoices_issuer\`
          FOREIGN KEY (\`issued_by_staff_account_id\`) REFERENCES \`staff_accounts\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await queryRunner.query(`
      CREATE TABLE \`invoice_bookings\` (
        \`invoice_id\` CHAR(36) NOT NULL,
        \`booking_id\` CHAR(36) NOT NULL,
        \`booking_reference\` VARCHAR(24) NOT NULL,
        PRIMARY KEY (\`invoice_id\`,\`booking_id\`),
        UNIQUE KEY \`UQ_invoice_bookings_booking\` (\`booking_id\`),
        KEY \`IDX_invoice_bookings_invoice\` (\`invoice_id\`),
        CONSTRAINT \`FK_invoice_bookings_invoice\`
          FOREIGN KEY (\`invoice_id\`) REFERENCES \`issued_invoices\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT \`FK_invoice_bookings_booking\`
          FOREIGN KEY (\`booking_id\`) REFERENCES \`bookings\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }
  async down(): Promise<void> {
    /* Financial records require an explicit reviewed manual rollback. */
  }
}
