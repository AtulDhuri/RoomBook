import { MigrationInterface, QueryRunner } from "typeorm";

const TABLE_OPTIONS =
  "ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_unicode_ci";

/**
 * Additive Phase 2 cancellation-policy migration.
 *
 * Creates only `cancellation_policies`, its active/default index, and the
 * single starter policy. It does not alter, drop, truncate, rename, or mutate
 * any Phase 1 table or row, and it creates no other Phase 2 table.
 *
 * Requirements: 1.2, 1.3, 1.4, 10.1, 10.3.
 */
export class Phase2CancellationPolicies1798267582678
  implements MigrationInterface
{
  name = "Phase2CancellationPolicies1798267582678";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`cancellation_policies\` (
        \`id\` CHAR(36) NOT NULL,
        \`name\` VARCHAR(80) NOT NULL,
        \`cutoff_days\` SMALLINT UNSIGNED NOT NULL,
        \`late_charge_type\` ENUM('none','fixed','percent') NOT NULL,
        \`late_charge_value\` DECIMAL(12,2) NOT NULL,
        \`is_default\` BOOLEAN NOT NULL,
        \`is_active\` BOOLEAN NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL,
        \`updated_at\` DATETIME(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        KEY \`IDX_cancellation_policies_active_default\` (
          \`is_active\`, \`is_default\`
        )
      ) ${TABLE_OPTIONS}
    `);

    await queryRunner.query(`
      INSERT INTO \`cancellation_policies\` (
        \`id\`,
        \`name\`,
        \`cutoff_days\`,
        \`late_charge_type\`,
        \`late_charge_value\`,
        \`is_default\`,
        \`is_active\`,
        \`created_at\`,
        \`updated_at\`
      ) VALUES (
        '00000000-0000-4000-8000-000000000001',
        'Standard cancellation',
        1,
        'percent',
        100.00,
        1,
        1,
        UTC_TIMESTAMP(3),
        UTC_TIMESTAMP(3)
      )
    `);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Phase 2 rollback is intentionally manual. The additive migration never
    // removes tables or rows automatically; an operator must review and back
    // up the schema before any cleanup.
  }
}