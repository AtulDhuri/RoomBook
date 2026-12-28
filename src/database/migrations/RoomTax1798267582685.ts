import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Adds the current tax rule to `property_settings` and the copy each booking
 * keeps. Both are nullable: existing bookings stay without tax.
 */
export class RoomTax1798267582685 implements MigrationInterface {
  name = "RoomTax1798267582685";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "ALTER TABLE `property_settings` ADD COLUMN `tax_rule` VARCHAR(300) NULL",
    );
    await queryRunner.query(
      "ALTER TABLE `bookings` ADD COLUMN `tax_rule` VARCHAR(300) NULL",
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE `bookings` DROP COLUMN `tax_rule`");
    await queryRunner.query(
      "ALTER TABLE `property_settings` DROP COLUMN `tax_rule`",
    );
  }
}
