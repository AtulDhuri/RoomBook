# Phase 2 Repository Inspection

- Inspection date: 2026-12-26 18:51:53 +05:30
- Workspace: `d:\Eraseahue_RoomBooking`
- Spec: `.kiro/specs/room-booking-phase-2/`
- Task: 1.1, "Re-inspect Phase 1 before creating Phase 2 application files"
- Requirements: 1.1, 1.2, 1.5

## Result

Phase 1 is present and healthy. The configured local schema is `RoomBook`; it contains the six expected Phase 1 tables, the TypeORM `migrations` bookkeeping table, and one recorded `Phase1Foundation1798267582675` migration. All ten planned Phase 2 table names are absent, and no Phase 2 index or foreign-key name was found.

No database-object conflict was found. No Phase 2 application file, view, test, or migration was created. No migration, rollback, seed, `CREATE`, `ALTER`, `DROP`, `TRUNCATE`, `RENAME`, `INSERT`, `UPDATE`, or `DELETE` statement was executed. Schema inspection used read-only `information_schema` queries and `SELECT COUNT(*)` statements through the existing validated `.env` connection settings; credentials and row values are not copied into this report.

The existing Jest suite passes: 7 suites, 70 tests. `npm run build` also passes.

Two Phase 1 test files contain deliberate Phase 1-only assertions that later Phase 2 tasks must update when the corresponding registry or navigation additions are made. They are named under "Conflicts and Later Integration Changes" below. Neither was replaced during this task.

## Source, Module, and Registry Findings

| Integration point                                                   | Observed Phase 1 state                                                                                                                                                                                                                           | Phase 2 decision                                                                                                                                                                                       |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/app.module.ts`                                                 | `AppModule.register` imports `CommonHttpModule`, `AppConfigModule`, `DatabaseModule`, `AuthModule`, `StaffModule`, `AuditModule`, and `HomeModule`. Global guards are `AuthenticationGuard` and `RolesGuard`.                                    | Append `PropertyModule`, `RoomsModule`, `GuestsModule`, `CancellationPoliciesModule`, `BookingsModule`, and `PaymentsModule` after the existing imports. Do not reorder or remove Phase 1 modules.     |
| `src/database/data-source.ts`                                       | `registeredMigrations` contains only `Phase1Foundation1798267582675`. `registeredEntities` contains `StaffAccount`, `SessionRecord`, `LoginAttemptRecord`, `LoginRateLimitBucket`, `AuditEvent`, and `ApplicationBootstrapState`, in that order. | Register `Phase2Operations<timestamp>` after the Phase 1 migration and append the ten Phase 2 entities without editing Phase 1 entity classes. Preserve the explicit arrays; no runtime globs.         |
| TypeORM safety settings                                             | `synchronize: false`, `migrationsRun: false`, `migrationsTransactionMode: "each"`, `autoLoadEntities: false`, `charset: "utf8mb4"`, and `timezone: "Z"`.                                                                                         | Keep every setting unchanged. HTTP startup must continue to avoid migrations and schema synchronization.                                                                                               |
| `src/auth/permissions.ts`                                           | `PERMISSION_MAP.common` is Admin + Staff and `PERMISSION_MAP.admin` is Admin only. Missing permission metadata is denied.                                                                                                                        | Reuse the existing `@Roles` policies on every Phase 2 route and `@CsrfProtected()` on every state-changing route. No new role or route-permission mechanism is needed.                                 |
| `src/auth/navigation-policy.ts`                                     | Entries are Home, Staff (`/staff`), Activity log (`/activity-log`), Change password, and Sign out. Navigation is derived from the same permission objects as the guards.                                                                         | Add Bookings and Guests for both roles, plus Rooms and Cancellation policies for Admin. Do not add template-only authorization or change existing destinations.                                        |
| `src/auth/admin-path-authorization.middleware.ts` and `src/main.ts` | Session middleware and method-agnostic Administrator-path authorization run on the HTTP adapter before Nest route resolution; CSRF and safe error handling are already wired.                                                                    | Add `/rooms` and `/cancellation-policies` to the Admin path list and retain explicit route metadata as the primary permission contract.                                                                |
| `src/audit/audit.service.ts`                                        | `AUDIT_ACTIONS` contains 12 canonical Phase 1 actions. Metadata is rebuilt through an allowlist limited to `changedFields`, role before/after, and account status before/after. Writes accept a transactional `EntityManager`.                   | Extend only the action, changed-field, identifier/date/status metadata allowlists and sanitization rules. Keep `audit_events` unchanged and pass Phase 2 transaction managers for atomic audit writes. |
| `src/audit/audit.controller.ts`                                     | Action labels, filter options, and metadata display labels are explicit allowlisted maps. Unknown stored actions render as "Recorded activity".                                                                                                  | Add labels for the design's Phase 2 actions. Do not render arbitrary stored metadata.                                                                                                                  |
| `audit_events.action`                                               | `VARCHAR(80)`, so every planned Phase 2 action name fits without a column change.                                                                                                                                                                | No `ALTER` is needed for action names.                                                                                                                                                                 |
| `nest-cli.json`                                                     | Copies `views/**/*` to `dist/views` and `public/**/*` to `dist/public`.                                                                                                                                                                          | Existing asset copying covers new Phase 2 view folders; no frontend build or extra service is needed.                                                                                                  |
| `src/common/views/handlebars-view.ts`                               | Handlebars compilation rejects triple-brace output, `{{& value}}`, and raw blocks; only the layout `body` placeholder is allowed. Partials are registered from `views/partials`.                                                                 | Add escaped Phase 2 templates and reuse existing form, error, feedback, navigation, and CSRF partials.                                                                                                 |
| `src/common/http/static-assets.ts`                                  | Bootstrap is served from the installed `bootstrap` package; application assets are served from `public`.                                                                                                                                         | Reuse local Bootstrap and existing CSS/JS. No CDN or new frontend asset pipeline is needed.                                                                                                            |

## Local Database Findings

### Registry and Object Inventory

The `migrations` table contains exactly one row: `Phase1Foundation1798267582675`, timestamp `1798267582675`. The six business tables are all InnoDB with `utf8mb4_unicode_ci` collation, matching the Phase 1 migration's table options. Their observed columns, index names, and foreign keys match the Phase 1 migration and entity metadata tests.

| Phase 1 table                 | Observed definition summary                                                                                                                                                                                                                                                | Observed rows |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------: |
| `staff_accounts`              | 11 columns; primary key `id`; `UQ_staff_accounts_login_identifier`; `IDX_staff_accounts_role_is_active`; `role` enum `Admin`, `Staff`.                                                                                                                                     |             1 |
| `session_records`             | 12 columns; primary key `id`; unique token and public-token indexes; staff/revoked and expiry indexes; `FK_session_records_staff_account_id` to `staff_accounts.id`; `BINARY(32)` session token and CSRF secret.                                                           |             6 |
| `login_attempt_records`       | 4 columns; auto-increment primary key; login/IP/time and IP/time indexes.                                                                                                                                                                                                  |             0 |
| `login_rate_limit_buckets`    | 5 columns; auto-increment primary key; `UQ_login_rate_limit_buckets_scope_scope_key_hash`; `BINARY(32)` scope key hash.                                                                                                                                                    |             2 |
| `audit_events`                | 8 columns; auto-increment primary key; observed indexes `IDX_audit_events_occurred_at`, actor account, actor login, action, outcome, and the four documented composite indexes; `FK_audit_events_actor_staff_account_id` to `staff_accounts.id`; `metadata JSON NOT NULL`. |             4 |
| `application_bootstrap_state` | 2 columns; primary key `id`; nullable `initial_admin_completed_at DATETIME(3)`.                                                                                                                                                                                            |             1 |

All observed Phase 1 timestamp columns are `DATETIME(3)`, including nullable timestamp columns where applicable. `staff_accounts`, `session_records`, and the audit/session foreign keys use `CHAR(36)` UUID identifiers. The two foreign keys both reference `staff_accounts(id)` and are restrictive.

### Phase 2 Name Conflict Check

These required tables were checked and are absent from `RoomBook`:

`property_settings`, `rooms`, `room_price_overrides`, `cancellation_policies`, `guests`, `guest_preferences`, `bookings`, `booking_nightly_rates`, `payments`, and `booking_food_notes`.

Because all ten tables are absent, none of their planned indexes, constraints, or foreign keys exists either. No conflicting object is being replaced or renamed.

If a later credentialed inspection finds any Phase 2 table, index, constraint, or foreign key already present, the migration must stop before creating or replacing anything and report the exact schema-qualified object name, for example `RoomBook.rooms` or `RoomBook.rooms.UQ_rooms_room_number`. The same stop-and-report rule applies if a planned Phase 2 object conflicts with an unexpected non-Phase-1 table.

### Preservation Constraints for the Phase 2 Migration

- Create only the ten Phase 2 tables, their indexes and foreign keys, and the required `property_settings` seed and default cancellation-policy seed.
- Permit foreign keys to Phase 2 tables and existing `staff_accounts` only.
- Use InnoDB, `utf8mb4`, `utf8mb4_unicode_ci`, exact `DECIMAL(12,2)` money, UTC `DATETIME(3)` instants, and the existing server-clock/`Asia/Kolkata` business-date decisions from the design.
- Exclude `ALTER`, `DROP`, `TRUNCATE`, `RENAME`, and all Phase 1 row mutations. The migration must not update `application_bootstrap_state`, staff accounts, sessions, login-throttle rows, or audit rows.
- Preserve the Phase 1 migration and its recorded row. Register Phase 2 after it.
- Take a restorable backup before any non-disposable migration. Any rollback must be manual, reviewed, and limited to Phase 2 objects after that backup. Task 1.1 did not need or take a backup because it changed no schema or data.

## Existing Tests and Validation

| Suite                                          | Coverage relevant to Phase 2                                              | Baseline |
| ---------------------------------------------- | ------------------------------------------------------------------------- | -------- |
| `test/unit/auth/auth-routes.spec.ts`           | Session, login, CSRF, permission and password routes, navigation models.  | PASS     |
| `test/unit/auth/auth-views.spec.ts`            | Escaped authentication and password views.                                | PASS     |
| `test/unit/staff/staff-account-routes.spec.ts` | Administrator staff routes, validation and audit integration.             | PASS     |
| `test/unit/staff/staff-views.spec.ts`          | Escaped staff administration views and forms.                             | PASS     |
| `test/unit/audit/audit-filtering.spec.ts`      | Audit allowlists, filters, safe projections and audit page.               | PASS     |
| `test/unit/home/home-routes.spec.ts`           | Role-specific landing actions and navigation.                             | PASS     |
| `test/unit/database/entity-metadata.spec.ts`   | Exactly six registered entities, their columns, indexes and foreign keys. | PASS     |

Command results:

- `npm test -- --runInBand`: 7 suites passed, 70 tests passed, 0 snapshots failed.
- `npm run build`: passed.
- Browser tests were not run: `test/browser/` contains only `.gitkeep`, so there is no Phase 1 browser suite to execute.

## Local Assets and Views

The layout, navigation, user summary, logout, CSRF field, form field/region, error summary, field error, and feedback partials already exist. Phase 1 views exist for authentication, home, staff, audit, and all standard error pages. `public/css/app.css` and `public/js/layout.js` exist. `public/vendor/` contains only `.gitkeep`; Bootstrap is intentionally supplied from `node_modules/bootstrap` by `static-assets.ts`, so the empty vendor folder is not a missing-asset conflict.

The Phase 2 view directories under `views/rooms`, `views/guests`, `views/bookings`, `views/payments`, and `views/cancellation-policies` do not yet exist and were not created. Source areas under `src/property`, `src/rooms`, `src/guests`, `src/cancellation-policies`, `src/bookings`, `src/payments`, `src/common/money`, and `src/common/dates` do not yet exist and were not created.

## Conflicts and Later Integration Changes

### Database Objects

None. All ten Phase 2 table names are absent, the six Phase 1 tables match their migration, and no conflicting index or foreign-key name was found.

### Phase 1-Scoped Test Assertions

These are expected integration changes, not reasons to rewrite tests during task 1.1:

1. `test/unit/database/entity-metadata.spec.ts` (the test named `registers exactly the six Phase 1 entities`, around lines 46-62) requires `registeredEntities` and the metadata table list to equal exactly six entries. Task 1.2 must deliberately extend this assertion to all sixteen registered entities and tables while retaining every Phase 1 column, index, enum, and foreign-key check. The current Phase 1 assertions must not be weakened.
2. `test/unit/home/home-routes.spec.ts` (the test named `renders Admin primary and secondary actions without later-phase links`, around lines 156-172) requires the Admin home page not to contain `/rooms`, `/bookings`, or `/guests`. The design requires navigation additions for those destinations, so the navigation implementation must update this Phase 1-only expectation. Keep the test's unrelated checks for one primary action, existing staff/password links, escaping, and logout CSRF.

No other source-file name conflict was found. The planned Phase 2 directories and files are absent. The workspace is not a Git repository, so there is no Git working-tree protection; later tasks must re-read every existing file before editing and must not replace the Phase 1 specification.

## Requirements Traceability

- **Requirement 1.1:** Inspected the current source, explicit entity and migration registries, all six Phase 1 tables, all seven existing test suites, views, public assets, and local schema before any Phase 2 application file was created. Findings and row counts are recorded above.
- **Requirement 1.2:** Selected only the documented navigation, audit allowlist/label, application-module, entity-registry, and migration-registry additions. Phase 1 table definitions and existing behavior remain unchanged. The additive migration constraints above preserve the six Phase 1 tables and their rows.
- **Requirement 1.5:** Verified all ten planned table names are absent. No conflicting database object exists to stop on. The migration rule requires a stop and an exact schema-qualified object name for any later conflict, without replacing the existing object. The two Phase 1-only test assertions are named rather than edited in this task.
