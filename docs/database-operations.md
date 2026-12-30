# Database Operations

Phase 1 uses one MySQL database and one shared TypeORM data-source configuration. The HTTP process, migration CLI, and initial-Administrator bootstrap CLI all use `src/database/data-source.ts`.

## Safety Boundaries

- HTTP startup validates the environment, opens the MySQL connection, and verifies connectivity before the HTTP listener starts. It does **not** run migrations, create schema, or run the initial-Administrator bootstrap.
- `synchronize` is `false` and `migrationsRun` is `false` in every environment. Schema changes happen only through the explicit migration commands below.
- A failed MySQL connection stops startup with a fixed `Database connection failed` diagnostic. The configured password and driver connection details are not printed.
- The normal HTTP process removes `INITIAL_ADMIN_LOGIN`, `INITIAL_ADMIN_PASSWORD`, and `INITIAL_ADMIN_DISPLAY_NAME` before loading configuration. Those values belong only to `npm run bootstrap:admin`.
- Migration files are registered explicitly in `src/database/data-source.ts`; runtime migration discovery is not used.

## Protected Credential Handling

Supply configuration through the process environment or a service manager. Never put database passwords in command-line arguments, shell history, CI logs, or committed files.

For MySQL client tools, use a protected option file. Keep it outside the repository, or use one of the ignored names `.my.cnf`, `.my.ini`, or `.mylogin.cnf`, and restrict access to the operator account:

```ini
# /etc/room-booking/mysql-backup.cnf
[client]
host=127.0.0.1
port=3306
user=room_booking_app
password=REPLACE_WITH_LOCAL_DATABASE_PASSWORD
```

On POSIX systems, run `chmod 600 /etc/room-booking/mysql-backup.cnf`. On Windows, restrict the file ACL to the operator account. Pass it to MySQL tools as the first option:

```sh
mysql --defaults-extra-file=/etc/room-booking/mysql-backup.cnf
```

Do not use `MYSQL_PWD` in shared shell profiles or CI logs, and do not enable shell tracing (`set -x`) while handling credentials. `.gitignore` excludes environment files, credential files, MySQL option files, and database dumps. Keep backups in an access-controlled directory, not in the repository.

## Command Reference

All migration commands build first, so the compiled data source and migrations in `dist` match the current source. They load the same validated `DB_*`, session, cookie, and rate-limit settings as HTTP startup.

| Command                    | Purpose                                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `npm run build`            | Compile the application without connecting to MySQL or running a migration.                                   |
| `npm run migration:show`   | Build and show each registered migration as executed (`[X]`) or pending (`[ ]`).                              |
| `npm run migration:run`    | Build and apply pending migrations in version order, recording each successful migration.                     |
| `npm run migration:revert` | Build and explicitly revert the last recorded migration by calling its `down` method and removing its record. |
| `npm run bootstrap:admin`  | Build and run the separate one-time Administrator command.                                                    |
| `npm start`                | Start the compiled HTTP process; it verifies MySQL but does not migrate or bootstrap.                         |

`migration:revert` is an operator action, not an automatic rollback. The Phase 1 foundation migration intentionally has a manual/no-op `down` method so it cannot silently remove tables or rows. Running `migration:revert` for that migration removes its TypeORM execution record only; it does **not** undo schema or data. Restore the pre-migration backup for a real rollback.

## Production Migration Procedure

1. Confirm the release build and migration contents have been reviewed. Do not run a production migration from an unverified working tree.
2. Confirm the target database and take a restorable backup using the command below.
3. Run `npm run migration:show` and record which migrations are pending.
4. Run `npm run migration:run`. Stop and follow the failure procedure if it exits non-zero.
5. Run `npm run migration:show` again and confirm every intended migration is recorded as executed.
6. Start or restart the HTTP process only after the migration succeeds. HTTP startup will not apply pending migrations for you.

### Restorable Backup Before Migration

Create the backup after confirming the target database and immediately before `migration:run`. Use a `mysqldump --single-transaction` backup as the recovery point. The following command uses the protected option file, takes a consistent InnoDB snapshot without blocking reads for the duration of the dump, and includes routines, triggers, and a `CREATE DATABASE`/`USE` preamble so the file can be restored directly:

```sh
mysqldump --defaults-extra-file=/etc/room-booking/mysql-backup.cnf \
  --single-transaction --quick --routines --triggers --hex-blob \
  --databases room_booking_phase1 \
  > /var/backups/room-booking/room_booking_phase1-YYYYMMDD-HHMMSS.sql
```

Replace `room_booking_phase1` with the configured `DB_NAME` and use a real timestamp in the file name. Confirm the command exits successfully and the dump is non-empty before migrating. Store it with the same access controls as the database credentials. On servers using GTID-based replication, add the appropriate reviewed `--set-gtid-purged` policy for the restore target.

Restore only after reviewing the target and stopping application writes:

```sh
mysql --defaults-extra-file=/etc/room-booking/mysql-backup.cnf \
  < /var/backups/room-booking/room_booking_phase1-YYYYMMDD-HHMMSS.sql
```

Test restores on a disposable instance periodically; a dump that has never been restored is not a verified recovery plan.

## Migration Failure Inspection

A migration run stops at the first failure. TypeORM writes a migration's execution record only after its `up` method completes successfully, so a failed migration is not recorded as successful and later pending migrations are not run. MySQL DDL can cause implicit commits, however, so a failed `up` method may have already applied part of its schema changes.

After a failure:

1. Preserve the CLI output. It identifies the failed migration and database error. Do not paste credential-bearing configuration into tickets or chat.
2. Check the command exit status and run `npm run migration:show`. The failed migration should still appear as pending (`[ ]`), while earlier successful migrations remain executed (`[X]`).
3. Inspect the actual schema and the TypeORM bookkeeping table to confirm the recorded state. Replace `<DB_NAME>` with the configured database name:

   ```sql
   SELECT `id`, `timestamp`, `name`
   FROM `<DB_NAME>`.`migrations`
   ORDER BY `id`;
   ```

4. Inspect the tables and columns the failed migration was creating or changing. Look for partially applied DDL before rerunning it. Do not manually insert a row into `migrations` to mark a failed migration successful.
5. Resolve the cause. If partial DDL or data changes cannot be reconciled safely, restore the pre-migration backup, correct the migration, rebuild, and rerun from a known state. Use `migration:revert` only for a migration whose `down` method is designed for the intended reversal.

## Startup Connection Failure

If MySQL is unavailable, credentials are wrong, or the configured database cannot be opened, startup exits before `app.listen()`. The diagnostic names the settings to check and does not include `DB_PASSWORD`. Startup retries are disabled for this safe connection failure so the process stops promptly. Fix the environment or MySQL service, then start the process again; do not work around the failure by enabling synchronization or automatic migrations.

## Phase 2 Rollback (Backup First)

Phase 2 migrations only add tables. They never alter, drop, or change Phase 1 tables or rows (`staff_accounts`, `audit_events`, and the other Phase 1 tables). Rollback is a manual operator procedure. Never run it without a verified backup.

### 1. Back up before `npm run migration:run`

1. Confirm the target database (`RoomBook`, or the configured `DB_NAME`).
2. Take the dump with the protected option file described above. Never type the password on the command line or save it in this document:

   ```sh
   mysqldump --defaults-extra-file=/etc/room-booking/mysql-backup.cnf \
     --single-transaction --quick --routines --triggers --hex-blob \
     --databases RoomBook > /var/backups/room-booking/RoomBook-YYYYMMDD-HHMMSS.sql
   ```

3. Verify the backup. The command must exit 0, the file must be non-empty, and it must contain `CREATE TABLE` statements for the six Phase 1 tables. Prefer a test restore on a disposable MySQL instance.
4. Record the Phase 1 release build (archived `dist` and `package.json`) so it can be redeployed.

### 2. Phase 2 migrations, in order

| Migration                                   | Tables added                                                                            |
| ------------------------------------------- | --------------------------------------------------------------------------------------- |
| `Phase2RoomManagement1798267582676`         | `rooms`                                                                                 |
| `Phase2RoomPricing1798267582677`            | `room_price_overrides`                                                                  |
| `Phase2CancellationPolicies1798267582678`   | `cancellation_policies` (plus a seeded default policy)                                  |
| `Phase2Guests1798267582679`                 | `guests`                                                                                |
| `Phase2GuestPreferences1798267582680`       | `guest_preferences`                                                                     |
| `Phase2AvailabilityFoundation1798267582681` | `property_settings` (seeded `INR`, `Asia/Kolkata`), `bookings`, `booking_nightly_rates` |
| `Phase2Payments1798267582682`               | `payments`                                                                              |
| `Phase2FoodOrderNotes1798267582683`         | `booking_food_notes`                                                                    |

Every `down` method is an intentional no-op. `npm run migration:revert` removes only the TypeORM record and leaves the schema and data in place, so do not use it as a rollback.

### 3. Roll back

1. Stop the application and redeploy the Phase 1 release build recorded above. Phase 2 routes and navigation are then gone, and the Phase 1 schema still works.
2. **Preferred:** restore the verified backup, using the restore command above. This discards all Phase 2 data and any Phase 1 changes made after the backup.
3. **Only if no Phase 2 data exists:** take a fresh backup and verify it. Then drop only these tables, in this order, and review each one before running it:

   ```sql
   DROP TABLE `booking_food_notes`;
   DROP TABLE `payments`;
   DROP TABLE `booking_nightly_rates`;
   DROP TABLE `bookings`;
   DROP TABLE `property_settings`;
   DROP TABLE `guest_preferences`;
   DROP TABLE `guests`;
   DROP TABLE `room_price_overrides`;
   DROP TABLE `rooms`;
   DROP TABLE `cancellation_policies`;
   DELETE FROM `migrations` WHERE `name` LIKE 'Phase2%';
   ```

   Never drop or change Phase 1 tables. Existing Phase 2 audit rows stay in `audit_events`.

4. Run `npm run migration:show`. Only the Phase 1 migration should be executed.

Offline payments are manual records. Payments rolled back with the database must be re-entered from the paper or bank receipts.

### 4. Post-rollback checks

- An existing Administrator can log in and out.
- The staff list opens and shows the expected accounts.
- The audit log is reachable and shows the Phase 1 events from before the rollback.
- Every Phase 1 route in the navigation responds, and no Phase 2 navigation appears.
- Row counts of the six Phase 1 tables match the backup.
