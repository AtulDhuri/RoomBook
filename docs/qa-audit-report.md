# QA, Security and Reliability Audit (28 Dec 2026)

## Verdict: NOT READY FOR CUSTOMER TESTING

Ten simultaneous booking requests freeze the whole application, and it does not recover on its own. Several other release blockers are listed below.

The database is **MySQL 8.0**, not PostgreSQL. The database checks were done against MySQL.

## Summary

| Item                                     | Result                                                              |
| ---------------------------------------- | ------------------------------------------------------------------- |
| Modules discovered / tested              | 16 / 16 (`cli` was exercised by running it, not by automated tests) |
| HTTP routes in the access-control tests  | 79                                                                  |
| Test cases executed                      | 374                                                                 |
| Passed                                   | 360                                                                 |
| Failed                                   | 14                                                                  |
| Line / branch / function coverage (Jest) | 79.1% / 57.6% / 80.7% (existing tests alone: 37.8% / 18.0% / 21.9%) |
| Build, TypeScript check                  | Pass                                                                |
| Linting                                  | Not run: the project has no linter                                  |
| Defects                                  | 1 critical, 6 high, 10 medium, 5 low                                |

| Suite                                                      | Passed / Total                |
| ---------------------------------------------------------- | ----------------------------- |
| Existing unit tests                                        | 120 / 120                     |
| `test/integration/security.spec.ts`                        | 181 / 184                     |
| `test/integration/workflows.spec.ts`                       | 51 / 58 (S3b is intermittent) |
| `test/integration/pool.spec.ts`                            | 2 / 4                         |
| `test/browser/ui.spec.ts` (Edge, desktop and mobile sizes) | 6 / 8                         |

## Release blockers

C1, H1, H2, H3, H4, H5 and H6.

## Critical

### C1. Ten concurrent bookings freeze the application

- **Module / location:** bookings. `src/bookings/booking.service.ts:800`, `src/bookings/booking-reference.service.ts:148`
- **Reproduce:** send 10 booking POSTs for 10 different rooms at once (`QA_POOL_TEST=1`, `pool.spec.ts`).
- **Expected:** all complete.
- **Actual:** 8 and 9 complete. At 10, no booking returns and even the sign-in page stops responding. It was still hung after more than 2 minutes.
- **Cause:** each booking holds a transaction connection, then asks the pool for a second one to read property settings. The default pool has 10 connections and no acquire timeout.
- **Fix:** read settings and the business date through the transaction's `manager`, or before the transaction starts. Set an explicit pool size and timeout.

## High

### H1. Rooms can be deactivated or shrunk while booked

- **Module / location:** rooms. `src/rooms/room.service.ts:718` and `:734`
- **Reproduce:** book a room, then deactivate it, or reduce its capacity below the booked guests.
- **Expected:** 409 (Phase 2 requirement: room deactivation).
- **Actual:** both succeed. The two checks are empty stubs.
- **Fix:** implement both checks against confirmed and checked-in bookings inside the same transaction.

### H2. A repeated payment submission is recorded twice

- **Module / location:** payments. `src/payments/payment.service.ts:424`
- **Reproduce:** POST the same partial payment twice (lost response, second tab, Back and resubmit).
- **Expected:** one payment.
- **Actual:** two payments. The balance limit only stops this once the total would be exceeded. The browser script blocks a plain double-click only.
- **Fix:** issue a one-time submission key with the form and store it under a unique constraint.

### H3. Normal concurrent use produces errors

- **Module / location:** auth and bookings. `src/auth/login-rate-limit.service.ts:268-441`, `src/bookings/availability.service.ts:262-303`
- **Reproduce:** (a) send 10 valid sign-ins for one account at once; (b) repeatedly book 8 different free rooms at once.
- **Expected:** all succeed.
- **Actual:** (a) 5 of 10 returned HTTP 500; wrong-password bursts also returned 500. (b) 11 of 80 bookings (14%) returned 409 "Review the details and try again".
- **Cause:** MySQL deadlocks, confirmed in InnoDB status for both paths. The existing retries (3 and 2 attempts) are not enough.
- **Fix:** reduce range locking (for example READ COMMITTED for these transactions) and retry with backoff.
- **Note:** two users signing in to different accounts at the same moment passed 5 of 5 rounds.

### H4. The application connects to MySQL as `root`

- **Module / location:** configuration (`.env`, `DB_USERNAME`)
- **Reproduce:** `SHOW GRANTS` with the configured credentials.
- **Expected:** an account limited to this database.
- **Actual:** all privileges on every database, including `FILE`, `SHUTDOWN` and `GRANT OPTION`. The password is 9 characters.
- **Fix:** use an account with `SELECT, INSERT, UPDATE, DELETE` on this database only, and a separate one for migrations. The app ran correctly with such an account. Read M7 before creating it.

### H5. MySQL is reachable on the network

- **Module / location:** MySQL server and Windows Firewall
- **Reproduce:** inspect `bind_address` and the inbound rules.
- **Expected:** bound to `127.0.0.1`, no inbound rule.
- **Actual:** `bind_address=*`; rules "Port 3306" and "Port 33060" allow any remote address on every profile; the current network is Public; `require_secure_transport=OFF`. The ports answered on the LAN address when tested from this machine. Access from a second device was **not verified**. Only `root@localhost` exists as a login today, which limits the exposure.
- **Fix:** set `bind-address=127.0.0.1` and `mysqlx-bind-address=127.0.0.1`, then remove both rules.

### H6. No backup routine for this application

- **Module / location:** operations (`docs/database-operations.md`)
- **Reproduce:** list scheduled tasks and the `backups/` folder.
- **Expected:** scheduled, access-restricted, off-machine backups.
- **Actual:** I found no scheduled task for this database, only manual files. A dump and restore on the test server matched row counts and checksums, so the method works.
- **Fix:** schedule encrypted dumps with off-machine copies and periodic restore tests.

## Medium

| ID  | Module, location                                                                                               | Reproduce                                                                           | Expected                               | Actual                                                                                                                                                    | Fix                                                               |
| --- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| M1  | bookings, `inline-guest.interceptor.ts:88-92`                                                                  | Double-submit a booking with a new guest name                                       | 1 guest                                | 2 guests                                                                                                                                                  | Create the guest inside the booking transaction                   |
| M2  | bookings, same lines                                                                                           | Book a taken room with a new guest                                                  | No guest saved                         | Orphan guest remains                                                                                                                                      | Same as M1                                                        |
| M3  | stays, `booking-modification.service.ts:1286`, `stay.service.ts:268`                                           | Check in today, try to check out today                                              | A way to check out                     | Both check-out routes return 409. This follows the spec                                                                                                   | Decide a same-day departure rule                                  |
| M4  | bookings, guests, dashboard: `booking-query.service.ts:135`, `guest.service.ts:557`, `dashboard.service.ts:31` | Open lists with 20,000 bookings and 10,000 guests                                   | Paginated                              | `/bookings` is 25 MB, `/guests` 11 MB; memory rose from 121 MB to 1.5 GB with 10 users on `/`                                                             | Paginate; query only the rows the dashboard shows                 |
| M5  | common, `safe-http-exception.filter.ts:86`                                                                     | Stop MySQL, load a page                                                             | Log names the error                    | Log has only request ID and status 500                                                                                                                    | Log error class, code and stack, with secrets removed             |
| M6  | configuration, `.env` and `backups/`                                                                           | `icacls`                                                                            | Operator only                          | Any local user can read; authenticated users can modify. Dumps are unencrypted and hold guest data                                                        | Restrict ACLs, move and encrypt dumps                             |
| M7  | database, `data-source.ts:114`                                                                                 | Use a `caching_sha2_password` account (MySQL default), restart MySQL, start the app | Starts                                 | "Database connection failed" until another client logs in once. Current `root` uses the deprecated `mysql_native_password`, so this does not happen today | Configure TLS or the server public key                            |
| M8  | dependencies, `package.json`                                                                                   | `npm audit --omit=dev`                                                              | No known issues                        | 3 high, 10 moderate (multer, qs, uuid and others). No upload route uses multer                                                                            | Plan the NestJS major upgrade; `npm audit fix` for `qs`           |
| M9  | staff, `password.service.ts:10`                                                                                | Create staff with password `123456`                                                 | Rejected                               | Accepted (the spec allows 6 characters)                                                                                                                   | Require a longer password and block common ones                   |
| M10 | deployment, `.env`, `login-rate-limit.service.ts:95`                                                           | Code and config review, **not executed**                                            | Production settings, per-client limits | `NODE_ENV=development`, `COOKIE_SECURE=false`, no TLS. Behind a proxy, all users would share one IP and one lockout counter                               | Set production values, terminate HTTPS, configure a trusted proxy |

## Low

| ID  | Module, location                    | Reproduce and actual                                                                                                             | Expected          | Fix                                 |
| --- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ----------------------------------- |
| L1  | views, `partials/form-region.hbs:3` | Nine form pages have duplicate HTML IDs (heading and form title)                                                                 | Unique IDs        | Use a different ID suffix           |
| L2  | auth                                | 50 anonymous sign-in page views stored 50 session rows; I found no cleanup                                                       | Bounded growth    | Purge expired rows                  |
| L3  | audit                               | `/activity-log` returns every event without pagination (from code and response size)                                             | Paginated         | Add paging                          |
| L4  | auth                                | Without private login paths (development only), signed-in pages lack `Cache-Control: no-store`. With them, the header is present | Always set        | Set it for every signed-in response |
| L5  | project                             | No linter configured                                                                                                             | Lint in the build | Add one                             |

## Workflow scenarios

| #   | Scenario                     | Result                                                          |
| --- | ---------------------------- | --------------------------------------------------------------- |
| 1   | Room to bill, full stay      | Pass (check-out date shifted in test data)                      |
| 2   | Advance, date change, cancel | Pass                                                            |
| 3   | Two users, same room         | Pass in 10 of 10 rounds (one booking)                           |
| 4   | Same booking twice           | Pass for bookings; fails for new guests (M1)                    |
| 5   | Payment saved, response lost | **Fail** (H2)                                                   |
| 6   | Restart during booking       | Pass: 11 forced kills, no partial records                       |
| 7   | Overlapping dates            | Pass                                                            |
| 8   | Inactive room, over capacity | Pass for new bookings; **fail** for changing a booked room (H1) |
| 9   | Guest with several bookings  | Pass                                                            |
| 10  | Several partial payments     | Pass                                                            |
| 11  | Cancel after partial payment | Pass, including 10 races                                        |
| 12  | Late check-out               | Pass through extension                                          |

Scenarios were verified over HTTP with database checks. Only sign-in, room creation, walk-in booking, payment and bill were also driven in a browser.

## Module checklist

| Module                             | Tested      | Open issues     |
| ---------------------------------- | ----------- | --------------- |
| auth, sessions, CSRF               | Yes         | H3, M10, L2, L4 |
| staff                              | Yes         | M9              |
| rooms and price overrides          | Yes         | H1              |
| cancellation policies              | Yes         | none found      |
| guests and preferences             | Yes         | M4              |
| bookings, availability, stays      | Yes         | C1, H3, M1-M4   |
| food notes                         | Yes         | none found      |
| payments                           | Yes         | H2              |
| billing, tax, settings             | Yes         | none found      |
| dashboard, home                    | Yes         | M4              |
| audit                              | Yes         | L3              |
| common, config, property, database | Yes         | M5, M7          |
| cli (admin bootstrap)              | Run by hand | none found      |

## Database findings

**Security**

- H4, H5, H6, M6 and M7 above.
- No SQL injection found. Injection strings, ID tampering and `LIKE` wildcards behaved as text.
- Errors shown to users and the startup failure message contained no credentials.
- `.env` and dumps are git-ignored and absent from git history.
- `default_table_encryption=OFF`, `general_log=OFF`, binary log on.

**Integrity**

- Money uses `DECIMAL(12,2)` and integer minor units; rounding and tax tests passed.
- Foreign keys and main unique keys are present. There are no `CHECK` constraints, so date order, positive amounts and non-overlap depend on application code.
- `synchronize=false`; all 11 migrations are applied on the real database. Most `down` methods are intentionally empty, so rollback means restoring a backup.
- Read-only checks on the real database found no anomalies, but it holds **0 bookings and 0 payments**, so this proves little.

## Performance (20,000 bookings, 10,000 guests, local machine)

| Request                            | Median      | Size        |
| ---------------------------------- | ----------- | ----------- |
| `/`                                | 884 ms      | 67 KB       |
| `/bookings`                        | 890 ms      | 25.8 MB     |
| `/payments`                        | 366 ms      | 23 KB       |
| `/guests`                          | 192 ms      | 11.3 MB     |
| Availability, booking detail, bill | under 50 ms | under 60 KB |

Startup took about 1.4 s. `/payments` scans the whole table because `paid_at` has no leading index.

## Recovery

- MySQL down: pages returned a safe 500 and the process stayed up.
- MySQL restarted: the running app recovered with a `mysql_native_password` account. With the test `caching_sha2_password` account it kept returning 500 (M7).
- Startup with MySQL down: exits with a clear message. Nothing restarts it automatically in this repository.

## Not verified or not covered

- Firefox, Safari, physical phones and tablets, screen readers.
- Production server, HTTPS, proxy, disk encryption, off-site backups.
- Firewall reachability from another device.
- Network loss between app and database in the middle of a transaction.
- Long-running memory leak (soak) test and load above 25 concurrent requests.
- Error-handling branches behind the 42% of branches not covered.

## Test files added

No application code, schema or production data was changed. The real database received read-only queries.

- `test/integration/harness.ts`, `security.spec.ts`, `workflows.spec.ts`, `pool.spec.ts`
- `test/browser/ui.spec.ts`

The 14 failing tests describe the defects above (M3 encodes a business decision still to be made). `npm test` without test settings runs the 120 unit tests and skips the integration tests.

To run them, start a **throwaway** MySQL server on a port other than 3306, then:

```powershell
$env:QA_DB_PORT = '3399'; $env:QA_DB_ROOT_PASSWORD = ''
npx jest test/integration --runInBand --forceExit
$env:QA_POOL_TEST = '1'; npx jest test/integration/pool.spec.ts --runInBand --forceExit
```

The browser tests also need a running app and the `QA_BASE_URL`, `QA_ADMIN_PATH`, `QA_ADMIN_LOGIN`, `QA_ADMIN_PASSWORD` and `QA_SHOTS` variables.
