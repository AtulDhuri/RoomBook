import { MigrationInterface, QueryRunner } from "typeorm";

import { APPLICATION_BOOTSTRAP_STATE_ID } from "../../cli/application-bootstrap-state.entity";

const TABLE_OPTIONS =
  "ENGINE=InnoDB DEFAULT CHARACTER SET=utf8mb4 COLLATE=utf8mb4_unicode_ci";

/**
 * Additive Phase 1 foundation migration.
 *
 * Creates only the six Phase 1 tables, their indexes and foreign keys, and
 * the singleton application bootstrap-state row. Every statement is additive:
 * pre-existing tables and rows are left untouched, and no later-phase table is
 * created. A conflict with an existing database object fails the migration so
 * the exact table can be reviewed manually.
 *
 * Requirements: 1.4, 1.5, 4.1, 4.3, 4.6, 13.4, 13.6.
 */
export class Phase1Foundation1798267582675 implements MigrationInterface {
  name = "Phase1Foundation1798267582675";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`staff_accounts\` (
        \`id\` CHAR(36) NOT NULL,
        \`login_identifier\` VARCHAR(254) NOT NULL,
        \`login_display\` VARCHAR(254) NOT NULL,
        \`display_name\` VARCHAR(120) NOT NULL,
        \`password_hash\` VARCHAR(512) NOT NULL,
        \`role\` ENUM('Admin', 'Staff') NOT NULL,
        \`is_active\` BOOLEAN NOT NULL,
        \`must_change_password\` BOOLEAN NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL,
        \`updated_at\` DATETIME(3) NOT NULL,
        \`password_changed_at\` DATETIME(3) NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_staff_accounts_login_identifier\` (\`login_identifier\`),
        KEY \`IDX_staff_accounts_role_is_active\` (\`role\`, \`is_active\`)
      ) ${TABLE_OPTIONS}
    `);

    await queryRunner.query(`
      CREATE TABLE \`session_records\` (
        \`id\` CHAR(36) NOT NULL,
        \`session_token_hash\` BINARY(32) NOT NULL,
        \`public_token_id\` CHAR(36) NOT NULL,
        \`csrf_secret\` BINARY(32) NOT NULL,
        \`staff_account_id\` CHAR(36) NULL,
        \`mode\` ENUM('anonymous', 'authenticated', 'restricted') NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL,
        \`last_activity_at\` DATETIME(3) NOT NULL,
        \`absolute_expires_at\` DATETIME(3) NOT NULL,
        \`revoked_at\` DATETIME(3) NULL,
        \`revocation_reason\` VARCHAR(40) NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_session_records_session_token_hash\` (\`session_token_hash\`),
        UNIQUE KEY \`UQ_session_records_public_token_id\` (\`public_token_id\`),
        KEY \`IDX_session_records_staff_account_revoked_at\` (\`staff_account_id\`, \`revoked_at\`),
        KEY \`IDX_session_records_absolute_expires_at\` (\`absolute_expires_at\`),
        KEY \`IDX_session_records_revoked_at\` (\`revoked_at\`),
        CONSTRAINT \`FK_session_records_staff_account_id\`
          FOREIGN KEY (\`staff_account_id\`) REFERENCES \`staff_accounts\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE RESTRICT
      ) ${TABLE_OPTIONS}
    `);

    await queryRunner.query(`
      CREATE TABLE \`login_attempt_records\` (
        \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        \`normalized_login\` VARCHAR(254) NOT NULL,
        \`source_ip\` VARCHAR(45) NOT NULL,
        \`attempted_at\` DATETIME(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        KEY \`IDX_login_attempt_records_login_ip_attempted_at\`
          (\`normalized_login\`, \`source_ip\`, \`attempted_at\`),
        KEY \`IDX_login_attempt_records_source_ip_attempted_at\`
          (\`source_ip\`, \`attempted_at\`)
      ) ${TABLE_OPTIONS}
    `);

    await queryRunner.query(`
      CREATE TABLE \`login_rate_limit_buckets\` (
        \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        \`scope\` ENUM('account_ip', 'ip') NOT NULL,
        \`scope_key_hash\` BINARY(32) NOT NULL,
        \`blocked_until\` DATETIME(3) NULL,
        \`updated_at\` DATETIME(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_login_rate_limit_buckets_scope_scope_key_hash\`
          (\`scope\`, \`scope_key_hash\`)
      ) ${TABLE_OPTIONS}
    `);

    await queryRunner.query(`
      CREATE TABLE \`audit_events\` (
        \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        \`occurred_at\` DATETIME(3) NOT NULL,
        \`actor_staff_account_id\` CHAR(36) NULL,
        \`actor_login_identifier\` VARCHAR(254) NULL,
        \`source_ip\` VARCHAR(45) NOT NULL,
        \`action\` VARCHAR(80) NOT NULL,
        \`outcome\` ENUM('success', 'failure') NOT NULL,
        \`metadata\` JSON NOT NULL,
        PRIMARY KEY (\`id\`),
        KEY \`IDX_audit_events_occurred_at\` (\`occurred_at\`),
        KEY \`IDX_audit_events_actor_staff_account_id\` (\`actor_staff_account_id\`),
        KEY \`IDX_audit_events_actor_login_identifier\` (\`actor_login_identifier\`),
        KEY \`IDX_audit_events_action\` (\`action\`),
        KEY \`IDX_audit_events_outcome\` (\`outcome\`),
        KEY \`IDX_audit_events_occurred_at_actor_staff_account_id\`
          (\`occurred_at\`, \`actor_staff_account_id\`),
        KEY \`IDX_audit_events_occurred_at_actor_login_identifier\`
          (\`occurred_at\`, \`actor_login_identifier\`),
        KEY \`IDX_audit_events_occurred_at_action\` (\`occurred_at\`, \`action\`),
        KEY \`IDX_audit_events_occurred_at_outcome\` (\`occurred_at\`, \`outcome\`),
        CONSTRAINT \`FK_audit_events_actor_staff_account_id\`
          FOREIGN KEY (\`actor_staff_account_id\`) REFERENCES \`staff_accounts\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE RESTRICT
      ) ${TABLE_OPTIONS}
    `);

    await queryRunner.query(`
      CREATE TABLE \`application_bootstrap_state\` (
        \`id\` TINYINT NOT NULL,
        \`initial_admin_completed_at\` DATETIME(3) NULL,
        PRIMARY KEY (\`id\`)
      ) ${TABLE_OPTIONS}
    `);

    await queryRunner.query(
      `
        INSERT INTO \`application_bootstrap_state\`
          (\`id\`, \`initial_admin_completed_at\`)
        SELECT ?, ? FROM DUAL
        WHERE NOT EXISTS (
          SELECT 1 FROM \`application_bootstrap_state\` WHERE \`id\` = ?
        )
      `,
      [APPLICATION_BOOTSTRAP_STATE_ID, null, APPLICATION_BOOTSTRAP_STATE_ID],
    );
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Phase 1 rollback is intentionally manual. The additive migration never
    // removes tables or rows automatically; an operator must review and back
    // up the schema before any cleanup.
  }
}