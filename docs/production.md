# Production setup, backups and restore

The application and MySQL 8.0 may be on the same machine or on separate hosts, including a managed database service. You need Node.js 22 or later, and the MySQL **8.0** client tools (`mysql`, `mysqldump`) wherever backups and restores run. MariaDB client tools do not accept these options. No Docker is needed. Nothing here deploys anything by itself.

## 1. Choosing a host: what to check

The provider must offer:

- MySQL 8.0 with TLS, and the certificate authority (CA) file, unless its certificate is publicly trusted.
- The right to create more than one database user with limited grants. A service that gives a single all-powerful user cannot meet the least-privilege requirement.
- A firewall or allow list for the database, or a private network.
- For the application: environment variables or protected files, HTTPS, and automatic restart.
- For backups: a machine with persistent disk. Some platforms erase the disk on every restart.

## 2. Settings

Keep secrets in the host's secret or environment settings, or in files **outside the application directory** named by `APP_ENV_FILE`, `MIGRATION_ENV_FILE` and `OPS_ENV_FILE` (`chmod 600`, or restrict with `icacls` on Windows). Never commit them.

Application:

```ini
NODE_ENV=production
PORT=3000
DB_HOST=<database host name>
DB_PORT=3306
DB_NAME=<database name>
DB_USERNAME=room_booking_app
DB_PASSWORD=<generated, 16+ characters>
# Database on another host: verify_identity (checks the certificate and name),
# or verify_ca for a private CA whose certificate does not carry the host name.
DB_SSL_MODE=verify_identity
# Either a file, or the PEM text in DB_SSL_CA_CERT (\n for line breaks).
# Omit both only if the certificate is publicly trusted.
DB_SSL_CA=/path/to/provider-ca.pem
SESSION_SECRET=<random, 32+ bytes>
COOKIE_SECURE=true
PUBLIC_ORIGIN=https://bookings.example.com
TRUST_PROXY=<the proxy's addresses or ranges>
ADMIN_LOGIN_PATH=/<random private path>
STAFF_LOGIN_PATH=/<random private path>
# Current trial term; all Admin and Staff access stops at this instant.
TRIAL_EXPIRES_AT=2027-01-30T23:59:59+05:30
# Desktop-only release: phones see "Desktop Version Required". true lifts this.
MOBILE_ACCESS_ENABLED=false
```

`verify_ca` does not check the host name. Use it only with a CA that signs your database alone.

The trial warning begins seven days before `TRIAL_EXPIRES_AT`. At expiry,
existing sessions and both private login portals are blocked by the server and
show the renewal screen. To renew access, set a later zoned ISO timestamp and
restart the application; no database migration is required.

Migrations (set only while migrating):

```ini
DB_MIGRATION_USERNAME=room_booking_migrator
DB_MIGRATION_PASSWORD=<generated>
```

Backup jobs:

```ini
DB_HOST=<database host name>
DB_PORT=3306
DB_NAME=<database name>
DB_SSL_MODE=verify_identity
DB_SSL_CA=/path/to/provider-ca.pem
BACKUP_DB_PASSWORD=<generated>
BACKUP_DIR=/path/to/persistent/backups
BACKUP_PUBLIC_KEY=/path/to/backup-public.pem
# A second location: a mounted share, or a command (no shell, JSON array).
BACKUP_OFFSITE_DIR=/mnt/offsite/room-booking
# BACKUP_UPLOAD_COMMAND=["rsync","-a","{file}","backup@other-host:/backups/"]
BACKUP_RETENTION_DAYS=14
BACKUP_OFFSITE_RETENTION_DAYS=30
BACKUP_KEEP_MIN=7
BACKUP_MAX_AGE_HOURS=26
# BACKUP_ALERT_COMMAND=["/usr/local/bin/notify","{message}"]
# MYSQLDUMP_PATH=   MYSQL_PATH=   (when not on PATH)
```

## 3. Database accounts

With the database administrator account the provider gives you, set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_SSL_MODE`, `DB_SSL_CA`, `DB_ADMIN_USER`, `DB_ADMIN_PASSWORD`, `APP_DB_PASSWORD`, `DB_MIGRATION_PASSWORD`, `BACKUP_DB_PASSWORD`, and:

```sh
DB_ACCOUNT_HOSTS=<the application server's address as the database sees it>
node ops/db-accounts.js           # preview the SQL
node ops/db-accounts.js --apply
```

- List the backup machine's address too if it differs. If the host gives no fixed address, use `DB_ACCOUNT_HOSTS=%` with `DB_ALLOW_ANY_HOST=true`, and restrict access another way.
- The restore account is created only when `RESTORE_DB_PASSWORD` is set. Create it on the server where you run restore drills, which need not be the production server.
- If the provider only manages users in its control panel, create them there with the privileges the preview shows.

Then check the application's settings: `node ops/db-verify.js`. There must be no `FAIL`. A `NOTE` marks a server setting that only the database host can confirm.

For a MySQL server you administer yourself, apply `ops/mysql-hardening.cnf`. If it is on a different machine from the application, bind it to a private address, not `127.0.0.1`.

## 4. Release

```sh
npm ci
npm run build
npm prune --omit=dev              # optional, after building
# Take a backup first (section 5). Set the migration credentials for this step only.
npm run migration:run:prod
node dist/main.js                 # run under the host's supervisor
```

On a new installation, create the first administrator before starting: set the three `INITIAL_ADMIN_*` variables, then `node dist/cli/bootstrap-admin.js`. Remove them afterwards.

**Supervision.** Any process manager that restarts an exited process works, and most hosts provide one. On your own machine, `ops/ecosystem.config.js` configures PM2 (free) for the application and the backup scheduler.

**HTTPS.** Either the host's proxy or load balancer terminates TLS, or set `TLS_CERT_PATH` and `TLS_KEY_PATH`.

- The proxy must set `X-Forwarded-Proto`, and replace or append `X-Forwarded-For`.
- List only the proxy's own addresses in `TRUST_PROXY`, including every proxy in a chain. A list that is too wide lets clients forge their address; one that is too narrow redirects every request in a loop.
- With a proxy on the same machine the application listens on `127.0.0.1`. With one elsewhere it listens on every interface, so the host's firewall must allow only the proxy. `LISTEN_HOST` overrides this.
- Health checks: use a TCP check. Over HTTP, anonymous requests get 404 because the sign-in pages are private, and requests without `X-Forwarded-Proto: https` get 308.

## 5. Backups

Keep the provider's own snapshots on if it has them; these backups are an independent second copy.

Create the key pair on **another machine** and copy only the public key to where backups run. Without the private key and its passphrase the backups cannot be read, so keep two copies of both.

```sh
BACKUP_PRIVATE_KEY_PASSPHRASE=... node ops/backup-keys.js /secure/place
```

Run `node ops/backup-scheduler.js` under a supervisor, or schedule `node ops/backup.js` daily and `node ops/backup-check.js` hourly. Set `OPS_ENV_FILE` or the variables.

Running them on a separate backup machine keeps the files away from both the application and database hosts. In that case `BACKUP_ALLOW_LOCAL_ONLY=true` is reasonable, though a second location is still better. Each run appends to `backup.log` in `BACKUP_DIR`.

An uploaded copy (`BACKUP_UPLOAD_COMMAND`) is not pruned or checked by these scripts; set retention at the destination.

## 6. Restore

Restores always go into a new `rb_restore_*` database. The scripts refuse an existing database, and the restore account has no rights elsewhere.

Run on a trusted machine that has the private key, with the `DB_*` connection settings, `RESTORE_DB_PASSWORD`, `BACKUP_PRIVATE_KEY` and `BACKUP_PRIVATE_KEY_PASSPHRASE`:

```sh
node ops/restore.js --file <backup.sql.gz.enc> --target rb_restore_check --drop-after   # monthly drill
node ops/restore.js --file <backup.sql.gz.enc> --target rb_restore_20261228             # real recovery
```

The script checks the file's integrity before creating anything, then checks tables, foreign keys and row counts.

To recover: stop the application, restore, create the grants on the restored database (`node ops/db-accounts.js --apply` with `DB_NAME` set to it), point `DB_NAME` at it, and start. The damaged database stays untouched. Payments taken after the backup must be re-entered from receipts.

## 7. Check on the real hosts

- The database refuses connections from any address you did not allow. Test from another network.
- `db-verify.js` passes from the application server, and each `NOTE` is confirmed with the provider.
- HTTPS has a trusted certificate, plain HTTP redirects, and `login_attempt_records.source_ip` shows real client addresses rather than the proxy's.
- The application port is reachable only through the proxy.
- The application recovers after a database restart or failover, and after a reboot.
- A backup arrives in the second location, a restore drill succeeds, and a deliberately failed backup raises an alert.
- Pages are fast enough with the real distance between the two hosts. Keep them in the same region.
- Connection limit: each application instance uses up to 10 connections, plus the backup job.

## Administrator database backup download

Administrators can open **Settings → Database backup** and download a current `.sql.gz` dump. The POST action is CSRF-protected, Admin-only, audited, limited to one in-process backup at a time, and writes only to a private temporary directory that is deleted after the response. The downloaded file contains guest, staff, financial, and authentication data and must be stored in an access-controlled location.

Install the MySQL 8.0 client tools on the application host. Set `MYSQLDUMP_PATH` when `mysqldump` is not on `PATH`. Prefer dedicated credentials instead of the runtime application account:

```env
BACKUP_DB_USER=room_booking_backup
BACKUP_DB_PASSWORD=REPLACE_WITH_A_SEPARATE_BACKUP_PASSWORD
MYSQLDUMP_PATH=/usr/bin/mysqldump
```

Grant only the permissions required to read the application schema:

```sql
CREATE USER 'room_booking_backup'@'APPLICATION_HOST'
  IDENTIFIED BY 'REPLACE_WITH_A_SEPARATE_BACKUP_PASSWORD';
GRANT SELECT, SHOW VIEW, TRIGGER ON `PRODUCTION_DATABASE_NAME`.*
  TO 'room_booking_backup'@'APPLICATION_HOST';
```

Use the real application host and database name. Keep these credentials in the process environment or secret manager, never in the repository. Browser downloads supplement the scheduled encrypted/off-site backup process; they do not replace it.
