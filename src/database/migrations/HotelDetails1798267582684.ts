import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Adds the hotel details printed on bills to the singleton
 * `property_settings` row. Only adds columns with empty defaults.
 */
export class HotelDetails1798267582684 implements MigrationInterface {
  name = "HotelDetails1798267582684";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`property_settings\`
        ADD COLUMN \`hotel_name\` VARCHAR(120) NOT NULL DEFAULT '',
        ADD COLUMN \`hotel_address\` VARCHAR(500) NOT NULL DEFAULT '',
        ADD COLUMN \`hotel_phone\` VARCHAR(30) NOT NULL DEFAULT '',
        ADD COLUMN \`hotel_email\` VARCHAR(254) NOT NULL DEFAULT '',
        ADD COLUMN \`hotel_tax_id\` VARCHAR(30) NOT NULL DEFAULT '',
        ADD COLUMN \`bill_note\` VARCHAR(300) NOT NULL DEFAULT ''
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`property_settings\`
        DROP COLUMN \`hotel_name\`,
        DROP COLUMN \`hotel_address\`,
        DROP COLUMN \`hotel_phone\`,
        DROP COLUMN \`hotel_email\`,
        DROP COLUMN \`hotel_tax_id\`,
        DROP COLUMN \`bill_note\`
    `);
  }
}
