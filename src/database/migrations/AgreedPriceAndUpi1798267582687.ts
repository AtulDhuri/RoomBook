import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Adds the price per night agreed with a guest (NULL means standard prices)
 * and UPI as a payment method. Existing rows are unchanged.
 */
export class AgreedPriceAndUpi1798267582687 implements MigrationInterface {
  name = "AgreedPriceAndUpi1798267582687";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "ALTER TABLE `bookings` ADD COLUMN `agreed_nightly_rate` DECIMAL(12,2) NULL",
    );
    await queryRunner.query(
      "ALTER TABLE `payments` MODIFY COLUMN `method` ENUM('cash','card_recorded','bank_transfer','other','upi') NOT NULL",
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("UPDATE `payments` SET `method` = 'other' WHERE `method` = 'upi'");
    await queryRunner.query(
      "ALTER TABLE `payments` MODIFY COLUMN `method` ENUM('cash','card_recorded','bank_transfer','other') NOT NULL",
    );
    await queryRunner.query("ALTER TABLE `bookings` DROP COLUMN `agreed_nightly_rate`");
  }
}
