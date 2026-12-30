import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Adds the one-time key of the form that recorded each payment. The unique
 * index stops a repeated submission from being saved twice. Existing payments
 * keep NULL, which a MySQL unique index allows any number of times.
 */
export class PaymentSubmissionKey1798267582686 implements MigrationInterface {
  name = "PaymentSubmissionKey1798267582686";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`payments\`
      ADD COLUMN \`submission_key\` CHAR(36) NULL,
      ADD UNIQUE KEY \`UQ_payments_submission_key\` (\`submission_key\`)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "ALTER TABLE `payments` DROP INDEX `UQ_payments_submission_key`, DROP COLUMN `submission_key`",
    );
  }
}
