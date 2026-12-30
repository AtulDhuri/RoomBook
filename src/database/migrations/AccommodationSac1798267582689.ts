import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Adds the property-wide accommodation SAC used for future invoice snapshots.
 * Existing issued-invoice JSON is deliberately not changed or backfilled.
 */
export class AccommodationSac1798267582689 implements MigrationInterface {
  name = "AccommodationSac1798267582689";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`property_settings\`
        ADD COLUMN \`accommodation_sac_code\` VARCHAR(6) NOT NULL DEFAULT '996311'
    `);
  }

  public async down(): Promise<void> {
    // Historical invoice/settings changes require an explicit reviewed rollback.
  }
}
