# Implementation Plan: Room Booking and Guest Management - Phase 1

## Overview

Implement only the approved Phase 1 secure foundation as one server-rendered NestJS TypeScript application using MySQL/InnoDB, TypeORM migrations, Handlebars, Bootstrap 5, and vanilla JavaScript. The sequence is inspection and preservation first, then configuration, additive persistence, security controls, staff administration, a simple browser UI, and final Phase 1 verification.

Every Phase 1 screen must be self-explanatory for hotel staff with limited computer experience: one clear primary action, short plain-language labels and instructions, obvious navigation, targets of at least 44 by 44 CSS pixels, minimal fields and choices, sensible defaults, forgiving forms, explicit confirmation for disruptive actions, visible text feedback, no hidden essential actions, and no icon-only controls. Simplicity is accepted through observed unassisted task completion, not inferred from participant age.

All implementation tasks assume the requirements and design documents are available. Decimal tasks are executable leaves; top-level tasks are epics or checkpoints. Tests are optional sub-tasks marked `*`, while their corresponding implementation tasks remain mandatory. No task may introduce Room, Guest, Booking, Food_Requirement, Invoice, Payment, PDF, CSV, dashboard, report, or other later-phase business artifacts, routes, services, templates, or navigation.

## Tasks

- [x] 1. Inspect and preserve the repository, then establish the application foundation
  - [x] 1.1 Inspect the workspace before generating any application file
    - Inspect `package.json`, lockfiles, TypeScript configuration, source directories, `.env.example`, `.gitignore`, database configuration, TypeORM entities, migrations, Handlebars views, static assets, tests, and documentation.
    - When MySQL access is available, inspect the target schema, table engines, and populated tables without changing data.
    - Record findings and selected integration actions in `docs/phase-1-repository-inspection.md`; preserve compatible existing source and use only additive database changes.
    - Stop any conflicting overwrite or destructive change and report the exact file path or table name for manual resolution.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_

  - [x] 1.2 Create the single NestJS TypeScript application skeleton
    - After inspection, create or minimally extend `package.json`, `package-lock.json`, `tsconfig.json`, `tsconfig.build.json`, `nest-cli.json`, `src/main.ts`, and `src/app.module.ts` without replacing compatible existing work.
    - Establish the design's `src/config`, `src/database`, `src/common`, `src/auth`, `src/staff`, `src/audit`, `src/cli`, `views`, `public`, `test`, and `docs` areas.
    - Add npm scripts for `build`, single-execution Jest tests, single-execution Playwright tests, migration status/run/revert, and Administrator bootstrap. Set `"test": "jest"` and `"test:browser": "playwright test"`. Document `npm test -- --runInBand` for Jest and `npm run test:browser` for Playwright; both commands execute their suites once and exit.
    - Use Express-backed NestJS, direct Node.js execution, Handlebars, Bootstrap 5, vanilla JavaScript, Jest, Supertest, `fast-check`, and Playwright; exclude separate applications and all prohibited infrastructure or UI frameworks.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 13.6_

  - [ ]* 1.3 Add foundation and fixed-stack smoke tests
    - Create `test/delivery/foundation.spec.ts` to verify required commands/configuration exist and prohibited production dependencies and later-phase module placeholders are absent.
    - Verify the inspection report is required before scaffold tasks and that the production dependency inventory contains no React, Angular, Next.js, Vite, Redis, WebSockets, workers, Docker requirement, PDFKit, or CSV business module.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.7, 13.6_

- [x] 2. Implement validated environment configuration and safe startup
  - [x] 2.1 Implement typed environment validation
    - Create `src/config/app-config.ts` and `src/config/env.validation.ts` with the immutable `AppConfig` contract from the design.
    - Validate `NODE_ENV`, `PORT`, database settings, session secret and durations, cookie policy, and all login-rate-limit settings before request handling.
    - Parse positive integers with a decimal-string allowlist and safe-integer checks; reject zero, negatives, fractions, exponent notation, padded values, `NaN`, and infinity. Apply defaults only when overrides are absent.
    - Enforce at least 32 UTF-8 bytes for production `SESSION_SECRET`, and require secure cookies in production.
    - Derive the 32-byte Session_Token_Lookup_Key from the validated `SESSION_SECRET` using HKDF-SHA256 with the fixed `room-booking-system/session-token-lookup/v1` context label; expose only the derived key in process memory for session-token lookup hashing.
    - Pass only the Session_Token_Lookup_Key to `SessionService`. The validated `SESSION_SECRET` is consumed only by this derivation in Phase 1 and is never used directly as a cookie value, session token, CSRF secret, or HMAC key.
    - _Requirements: 3.1, 3.2, 3.5, 3.6, 3.7, 3.8_

  - [x] 2.2 Add environment templates and secret-safe ignore rules
    - Create `.env.example` with every required setting and non-secret placeholders, including the bootstrap-only Administrator variables.
    - Update `.gitignore` to exclude `.env` variants, credentials, session secrets, password hashes, database dumps, coverage output, and Playwright reports without ignoring the example template.
    - _Requirements: 3.3, 3.4, 3.6_

  - [x] 2.3 Wire configuration into application startup
    - Update `src/main.ts` and `src/app.module.ts` so configuration is loaded and fully validated before the HTTP listener opens.
    - Report only the invalid setting name and validation rule; never print the supplied value. Keep bootstrap credentials unavailable to the normal HTTP process.
    - _Requirements: 3.1, 3.2, 3.5, 3.6, 3.7_

  - [ ]* 2.4 Write property test for configuration acceptance and diagnostics
    - **Property 1: Configuration acceptance and safe diagnostics**
    - **Validates: Requirements 3.1, 3.2, 3.5, 3.7**
    - Create `test/property/configuration.property.spec.ts` using at least 100 generated environment maps and assert invalid values never appear in diagnostics.

  - [ ]* 2.5 Add configuration unit and startup tests
    - Create `test/unit/config/env.validation.spec.ts` and `test/integration/config/startup.spec.ts` for every required variable, defaults, overrides, production secret bytes, invalid numeric forms, Session_Token_Lookup_Key derivation, raw-secret exclusion from `SessionService`, and secret-free startup failures.
    - _Requirements: 3.1, 3.2, 3.3, 3.5, 3.6, 3.7, 3.8_

- [x] 3. Establish MySQL, TypeORM, entities, and additive migrations
  - [x] 3.1 Configure the shared MySQL data source
    - Create `src/database/data-source.ts` and the database module with MySQL/InnoDB, `utf8mb4`, UTC timestamps, `synchronize: false`, `migrationsRun: false`, parameterized repository access, and explicit migration registration.
    - Reuse the same data-source configuration for HTTP, migration CLI, and bootstrap CLI; never enable runtime schema discovery or synchronization in development, test, or production.
    - _Requirements: 4.1, 4.2, 4.3, 12.3_

  - [x] 3.2 Define the Phase 1 persistence entities
    - Create TypeORM entities for `staff_accounts`, `session_records`, `login_attempt_records`, `login_rate_limit_buckets`, `audit_events`, and `application_bootstrap_state` under their owning modules.
    - Implement the columns, enums, UUID/key types, foreign keys, unique constraints, and indexes specified in the design. Do not create any later-phase entity.
    - _Requirements: 4.1, 4.3, 5.1, 7.1, 8.1, 12.5, 13.6_

  - [x] 3.3 Create the additive Phase 1 foundation migration
    - Create `src/database/migrations/Phase1Foundation<timestamp>.ts` to create only the six Phase 1 tables, their indexes/constraints, and the singleton bootstrap-state row.
    - Preserve every pre-existing table and row, avoid destructive statements, and create no later-phase table.
    - _Requirements: 1.4, 1.5, 4.1, 4.3, 4.6, 13.4, 13.6_

  - [x] 3.4 Wire migration commands, safe startup connection, and operations documentation
    - Complete `src/app.module.ts`, `src/main.ts`, and migration CLI wiring so HTTP verifies MySQL connectivity but never runs migrations or bootstrap automatically.
    - Add `migration:show`, `migration:run`, and explicit `migration:revert` commands and document them in `docs/database-operations.md`, including migration failure inspection and a restorable `mysqldump --single-transaction` backup before production migration.
    - Stop startup with a database connection failure that omits the configured password; failed migrations must stop the run and remain unrecorded as successful.
    - _Requirements: 2.6, 4.2, 4.4, 4.5, 4.7, 4.8_

  - [ ]* 3.5 Add MySQL migration and preservation integration tests
    - Create `test/integration/database/migrations.spec.ts` using an empty schema and an unrelated populated schema fixture.
    - Verify InnoDB, `utf8mb4`, `synchronize:false`, migration ordering/recording, representative failure behavior, additive schema creation, and preservation of every pre-existing row and value.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 13.3, 13.4_

- [x] 4. Checkpoint - Verify the application foundation
  - Ensure all tests pass, ask the user if questions arise.

- [x] 5. Implement the secure HTTP pipeline, base presentation, and safe errors
  - [x] 5.1 Add common middleware and browser security controls
    - Create the common HTTP setup for a 16 KiB URL-encoded body limit, disabled `X-Powered-By`, random request correlation IDs, same-origin static assets, and redacted logging.
    - Apply `Content-Security-Policy: default-src 'self'; frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer` to HTML responses.
    - Serve versioned Bootstrap 5 and vanilla JavaScript assets locally without a CDN or frontend build.
    - _Requirements: 2.2, 2.3, 11.2, 12.4, 12.6_

  - [x] 5.2 Create Handlebars layouts, partials, and generic error views
    - Configure Handlebars with escaped `{{value}}` output only and create `views/layouts`, `views/partials`, and `views/errors` for shared structure, feedback, HTTP 403, HTTP 404, and HTTP 500 pages.
    - Establish semantic landmarks, a skip link, labeled form regions, text feedback, visible-focus styling, and responsive 320/1280 CSS-pixel foundations.
    - Give every error page one plain-language Primary_Action, such as `Sign in` or `Go home`, and keep any alternative action secondary.
    - Render no later-phase navigation or business content, including placeholder links.
    - _Requirements: 11.1, 11.2, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.11, 11.12, 11.18, 11.19, 13.6, 13.7_

  - [x] 5.3 Implement safe exception handling and the final not-found boundary
    - Create common exception filters/handlers for HTTP 400, 401, 403, 404, 409, 429, and generic HTTP 500 browser responses.
    - Preserve only safe form state and field-level validation messages; production 500 output must contain no stack trace, SQL, environment value, secret, password, token, or cookie.
    - Route every unlisted non-Administrator path, including representative later-phase business URLs, to the generic Phase 1 HTTP 404 page. Expose a stable final-boundary ordering point so method-agnostic authorization middleware can run before it; do not require authentication for non-Administrator 404 pages.
    - _Requirements: 11.10, 12.2, 13.7_

  - [ ]* 5.4 Write property test for production error containment
    - **Property 29: Production errors expose no internal details**
    - **Validates: Requirements 11.10**
    - Create `test/property/error-containment.property.spec.ts` with at least 100 generated internal errors and secret-like values.

  - [ ]* 5.5 Write property test for escaped template output
    - **Property 28: User-entered text is escaped in rendered HTML**
    - **Validates: Requirements 11.9**
    - Create `test/property/template-escaping.property.spec.ts` with at least 100 generated strings containing HTML and script metacharacters.

  - [ ]* 5.6 Add HTTP security and error-page integration tests
    - Create `test/integration/http/security-pipeline.spec.ts` for headers, body limits, correlation IDs, safe error pages, local assets, and generic 404 behavior.
    - _Requirements: 2.2, 11.9, 11.10, 12.4, 13.7_

- [x] 6. Implement Argon2id password handling
  - [x] 6.1 Create the password service and password policy
    - Create `src/auth/password.service.ts` using Argon2id with at least 19,456 KiB memory, two iterations, parallelism one, and a unique cryptographically random salt per hash.
    - Persist only the encoded Argon2id value; never trim, normalize, log, or return plaintext passwords. Count Unicode code points and enforce 12 through 128 characters inclusive.
    - Provide verification and rehash-needs detection, plus a precomputed dummy hash for structurally similar unknown-account verification.
    - _Requirements: 5.3, 6.1, 6.2, 6.3, 6.9_

  - [ ]* 6.2 Write property test for Argon2id password storage
    - **Property 7: Passwords are stored only as independently salted Argon2id hashes**
    - **Validates: Requirements 6.1, 6.2**
    - Create `test/property/password-storage.property.spec.ts` with at least 100 generated valid passwords and independently generated hashes.

  - [ ]* 6.3 Write property test for password length boundaries
    - **Property 8: Password length boundaries are enforced**
    - **Validates: Requirements 6.3**
    - Create `test/property/password-length.property.spec.ts` with at least 100 generated Unicode strings, including both accepted boundaries and values outside them.

  - [ ]* 6.4 Add password service unit tests
    - Create `test/unit/auth/password.service.spec.ts` for encoded parameters, independent salts, valid/invalid verification, rehash detection, Unicode length counting, and secret-free errors.
    - _Requirements: 6.1, 6.2, 6.3, 6.9_

- [x] 7. Implement MySQL-backed sessions and secure cookies
  - [x] 7.1 Create session persistence, token generation, expiry, and resolution
    - Create `src/auth/session.service.ts` with 32-byte base64url opaque tokens, keyed HMAC-SHA256 token lookup hashes in MySQL using only the Session_Token_Lookup_Key injected by configuration, UUID internal identifiers, independent server-side CSRF secrets, anonymous/authenticated/restricted modes, activity updates, idle and absolute expiry, and revocation. The service must not read or directly use the raw `SESSION_SECRET`.
    - Store only keyed token hashes and session state in MySQL; never expose raw tokens or the application-wide secret in URLs, HTML, logs, cookies, or audit metadata, and never fall back to unkeyed token hashes.
    - _Requirements: 3.8, 7.1, 7.2, 7.5, 7.10_

  - [x] 7.2 Implement session middleware and cookie lifecycle
    - Create `src/auth/session.middleware.ts` and cookie helpers that resolve the `rbs_session` cookie on every request, reject malformed/unknown/expired/revoked sessions, clear invalid cookies, and redirect protected requests to login without protected content.
    - Set `HttpOnly`, `Path=/`, `SameSite=Lax`, no `Domain`, and production `Secure`; keep the cookie value limited to the opaque token and retain no client-side account or role state.
    - _Requirements: 7.2, 7.3, 7.4, 7.5, 7.6, 7.10_

  - [ ]* 7.3 Write property test for opaque server-backed session cookies
    - **Property 12: Session cookies contain only opaque server-backed tokens**
    - **Validates: Requirements 3.8, 7.1, 7.2**
    - Create `test/property/session-token.property.spec.ts` with at least 100 generated sessions and account attributes; assert independent random opaque tokens, keyed-only lookup storage, and exclusion of account, password, and CSRF data from cookies.

  - [ ]* 7.4 Write property test for session validity bounds
    - **Property 13: Session validity obeys idle and absolute bounds**
    - **Validates: Requirements 7.5**
    - Create `test/property/session-expiry.property.spec.ts` with at least 100 generated clock values and positive timeout overrides.

  - [ ]* 7.5 Write property test for invalid-session denial
    - **Property 14: Invalid sessions cannot reach protected content**
    - **Validates: Requirements 7.6**
    - Create `test/property/invalid-session.property.spec.ts` with at least 100 generated expired, revoked, malformed, and unknown token cases.

  - [ ]* 7.6 Add session and cookie integration tests
    - Create `test/integration/auth/session.spec.ts` for MySQL persistence across service instances, token entropy shape, keyed lookup storage without raw tokens, exact cookie attributes, invalid-cookie clearing, idle/absolute expiry, activity refresh, deactivated-account session denial, and forced invalidation after `SESSION_SECRET` rotation.
    - _Requirements: 3.8, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.10_

- [x] 8. Implement session-bound CSRF protection
  - [x] 8.1 Create the CSRF service, guard, and form-token helper
    - Create `src/auth/csrf.service.ts` and `src/auth/csrf.guard.ts` using HMAC-SHA256 over the session public token identifier with a random server-side session secret and constant-time comparison.
    - Require body-only `_csrf` tokens on every registered `POST`, `PUT`, `PATCH`, and `DELETE` route; reject missing, malformed, expired-session, foreign-session, and mismatched tokens with HTTP 403 before controller invocation. Do not bind the CSRF guard to unmatched method/path combinations so an authenticated Admin can reach normal 404 handling.
    - Expose escaped hidden-input rendering without placing tokens in URLs, logs, cookies, or audit metadata. SameSite remains an additional control, not the CSRF mechanism.
    - _Requirements: 9.1, 9.2, 9.4, 9.5_

  - [ ]* 8.2 Write property test for CSRF rejection without mutation
    - **Property 22: Invalid CSRF tokens prevent every state change**
    - **Validates: Requirements 9.1, 9.2**
    - Create `test/property/csrf-rejection.property.spec.ts` with at least 100 generated route/token/session combinations and handler spies.

  - [ ]* 8.3 Write property test for safe CSRF form rendering
    - **Property 24: CSRF forms use escaped hidden values without URL exposure**
    - **Validates: Requirements 9.4**
    - Create `test/property/csrf-rendering.property.spec.ts` with at least 100 generated session-bound tokens.

  - [ ]* 8.4 Add CSRF unit and integration tests
    - Create `test/unit/auth/csrf.service.spec.ts` and `test/integration/auth/csrf.spec.ts` for constant-time validation behavior, body-only extraction, all unsafe methods, independent session binding, and pre-controller rejection.
    - _Requirements: 9.1, 9.2, 9.4, 9.5_

- [x] 9. Implement persistent login rate limiting
  - [x] 9.1 Create the MySQL login rate-limit service
    - Create `src/auth/login-rate-limit.service.ts` using `login_attempt_records` and `login_rate_limit_buckets`, canonical login/IP keys, deterministic `SELECT ... FOR UPDATE` locking, sliding-window pruning, and pair/IP buckets.
    - Enforce defaults of five pair failures and 20 IP failures per 15 minutes, apply positive environment overrides, and return 15-minute blocks with positive integer `Retry-After` values.
    - Short-circuit password verification and account disclosure while blocked; clear pair failures/blocks on success and prune only expired attempts during login processing. Do not trust `X-Forwarded-For`.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7_

  - [ ]* 9.2 Write property test for account-and-IP throttling
    - **Property 17: Account-and-IP throttling enforces the configured threshold**
    - **Validates: Requirements 8.2, 8.4**
    - Create `test/property/rate-limit-pair.property.spec.ts` with at least 100 generated thresholds, windows, and failure timelines using a fake clock.

  - [ ]* 9.3 Write property test for source-IP throttling
    - **Property 18: Source-IP throttling aggregates across login identifiers**
    - **Validates: Requirements 8.3, 8.4**
    - Create `test/property/rate-limit-ip.property.spec.ts` with at least 100 generated failure distributions across identifiers.

  - [ ]* 9.4 Write property test for successful-login cleanup
    - **Property 19: Successful login clears pair failures**
    - **Validates: Requirements 8.5**
    - Create `test/property/rate-limit-success.property.spec.ts` with at least 100 generated unblocked failure histories.

  - [ ]* 9.5 Write property test for throttled-login short-circuiting
    - **Property 20: Throttled login short-circuits verification and account disclosure**
    - **Validates: Requirements 8.6**
    - Create `test/property/rate-limit-short-circuit.property.spec.ts` with at least 100 generated account states and blocked requests, using a password-verifier spy.

  - [ ]* 9.6 Write property test for attempt pruning
    - **Property 21: Login processing prunes only expired attempt records**
    - **Validates: Requirements 8.7**
    - Create `test/property/rate-limit-pruning.property.spec.ts` with at least 100 generated timestamps and windows.

  - [ ]* 9.7 Add persistent and concurrent rate-limit integration tests
    - Create `test/integration/auth/rate-limit.spec.ts` for restart persistence, pair and IP thresholds, overrides, block expiry, `Retry-After`, success cleanup, pruning, and concurrent attempts against disposable MySQL tables.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7_

- [x] 10. Checkpoint - Verify the security core
  - Ensure all tests pass, ask the user if questions arise.

- [x] 11. Implement transactional, secret-safe audit recording
  - [x] 11.1 Create the audit service and metadata allowlist
    - Create `src/audit/audit.service.ts` and typed audit commands/actions for login, logout, rate limiting, password changes, staff-account changes, role changes, session revocation, and CSRF rejection.
    - Record timestamp, actor or attempted login, source IP, allowlisted action/outcome, and safe metadata. Staff mutations and their audit events must share one transaction; authentication failures write immediately.
    - Accept only changed field names and previous/new role or status values where applicable. Reject raw request bodies and exclude passwords, hashes, tokens, cookies, SQL, stack traces, and credentials.
    - _Requirements: 6.9, 12.5, 12.6, 12.7_

  - [ ]* 11.2 Write property test for complete audit events
    - **Property 32: Covered security actions create complete audit events**
    - **Validates: Requirements 12.5**
    - Create `test/property/audit-completeness.property.spec.ts` with at least 100 generated covered actions and outcomes.

  - [ ]* 11.3 Write property test for safe staff-change metadata
    - **Property 33: Staff-account audit metadata describes only safe changes**
    - **Validates: Requirements 12.7**
    - Create `test/property/audit-metadata.property.spec.ts` with at least 100 generated account mutations and non-allowlisted input fields.

  - [ ]* 11.4 Add audit persistence and transaction tests
    - Create `test/integration/audit/audit-service.spec.ts` for required fields, changed-field metadata, rollback when audit persistence fails, and secret exclusion.
    - _Requirements: 12.5, 12.6, 12.7_

- [x] 12. Implement login, logout, password change, and session rotation
  - [x] 12.1 Create the authentication service
    - Create `src/auth/auth.service.ts` to coordinate rate limiting, dummy-hash verification, active-account checks, generic failures, full/restricted sessions, anonymous-session rotation, logout revocation, and password changes.
    - On successful authentication, clear pair failures, revoke the pre-authentication session, and issue a distinct staff session and CSRF secret. Deactivated and unknown accounts must produce the same HTTP 401 outcome at the controller boundary.
    - On password change, verify the current password, hash the replacement before the transaction, clear `must_change_password`, revoke other sessions, and replace a restricted current session with a full session.
    - _Requirements: 5.11, 6.4, 6.5, 6.6, 6.7, 6.8, 7.7, 7.8, 7.9, 8.5, 9.3_

  - [x] 12.2 Create authentication controllers, DTOs, and routes
    - Create `src/auth/auth.controller.ts` and login/password-change DTOs for `GET /login`, `POST /login`, `GET /logout`, `POST /logout`, `GET /account/password`, and `POST /account/password`.
    - Map successful unrestricted login to `/`, restricted login to password change, invalid credentials to HTTP 401 with exactly `Invalid login credentials`, wrong current password to HTTP 400, rate limiting to HTTP 429, and logout to the login page.
    - Use server-side allowlist validation and CSRF protection on every state-changing route.
    - Attach `@Public()` to the login routes and `@Authenticated({ allowRestricted: true })` to logout and password-change routes. Every registered route must carry explicit permission metadata; missing metadata is denied.
    - _Requirements: 6.4, 6.5, 6.6, 6.7, 6.8, 7.9, 9.1, 12.1, 12.2_

  - [ ]* 12.3 Write property test for generic failed authentication
    - **Property 9: Failed authentication is generic and creates no session**
    - **Validates: Requirements 6.6**
    - Create `test/property/authentication-failure.property.spec.ts` with at least 100 generated invalid credentials and deactivated-account cases.

  - [ ]* 12.4 Write property test for successful password changes
    - **Property 10: Successful password change revokes other sessions**
    - **Validates: Requirements 6.7, 7.8**
    - Create `test/property/password-change-success.property.spec.ts` with at least 100 generated accounts, passwords, and session collections, including restricted sessions.

  - [ ]* 12.5 Write property test for failed password changes
    - **Property 11: Failed password change preserves credentials and sessions**
    - **Validates: Requirements 6.8**
    - Create `test/property/password-change-failure.property.spec.ts` with at least 100 generated incorrect current passwords and session collections.

  - [ ]* 12.6 Write property test for authentication session rotation
    - **Property 15: Authentication rotates the pre-authentication session**
    - **Validates: Requirements 7.7**
    - Create `test/property/session-rotation.property.spec.ts` with at least 100 generated usable anonymous sessions.

  - [ ]* 12.7 Write property test for logout revocation
    - **Property 16: Logout revokes the current session**
    - **Validates: Requirements 7.9**
    - Create `test/property/logout.property.spec.ts` with at least 100 generated authenticated and restricted sessions.

  - [ ]* 12.8 Write property test for CSRF rotation after authentication
    - **Property 23: Authentication replaces the CSRF token**
    - **Validates: Requirements 9.3**
    - Create `test/property/csrf-rotation.property.spec.ts` with at least 100 generated anonymous sessions and successful authentications.

  - [ ]* 12.9 Add authentication HTTP integration tests
    - Create `test/integration/auth/authentication.spec.ts` only after tasks 16.1 through 16.4 have completed every layout, page, and landing view. Exercise full and restricted login, generic 401 responses, deactivated accounts, logout, session/CSRF rotation, password change, cookies, rate-limit integration, audit events, and safe redirects against those completed Handlebars pages.
    - _Requirements: 6.4, 6.5, 6.6, 6.7, 6.8, 7.7, 7.8, 7.9, 8.5, 9.3_

- [x] 13. Enforce explicit server-side role authorization
  - [x] 13.1 Create permission metadata, authentication/role guards, and navigation policy
    - Create `src/auth/authentication.guard.ts`, `src/auth/roles.guard.ts`, and reusable `Public`, `Authenticated`, and `Roles(Admin | Staff)` metadata decorators. Require route tasks 12.2, 14.2, and 14.4 to attach explicit permission metadata to every route they register.
    - Create `src/auth/admin-path-authorization.middleware.ts` and register session resolution first, then Administrator-path authorization, as match-all `use` handlers on the underlying HTTP adapter in `src/main.ts`. Register both before Nest route/controller initialization and the terminal 404 handler. Do not rely only on a controller guard or route-bound middleware, because those do not run for method mismatches or unregistered paths.
    - Match raw and safely decoded paths at the `/admin` or `/admin/` segment boundary using router-compatible normalization, including malformed-encoding fail-closed behavior. Exclude similarly prefixed paths such as `/administrator`.
    - For every HTTP method and independent of route registration, redirect missing/anonymous/invalid sessions on an Administrator_Path to login without protected content, return HTTP 403 for restricted sessions and authenticated Staff before CSRF, body validation, controller/service execution, or 404 handling, and allow authenticated Admin requests to continue to normal route processing or the generic 404 handler. Staff requests such as `PATCH /admin/staff` (method mismatch) and `DELETE /admin/unregistered` (unregistered path) must both return HTTP 403 with no account, role, business-state, or Audit_Event mutation.
    - Deny protected routes with no explicit permission, redirect unauthenticated page requests without protected content, and restrict restricted sessions to password change/logout. Keep route-specific CSRF guards on registered state-changing route/method pairs only so an authenticated Admin unsupported method can reach normal 404 handling.
    - Derive role-permitted navigation from the same server-side permission map used by guards.
    - _Requirements: 5.11, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 13.9_

  - [ ]* 13.2 Write property test for the authorization matrix
    - **Property 25: Server authorization matches the explicit permission matrix**
    - **Validates: Requirements 10.1, 10.2, 10.3, 10.4, 10.5, 10.8, 13.9**
    - Create `test/property/authorization-matrix.property.spec.ts` with at least 100 generated request path/method/role/session-state combinations, including registered route/method pairs, method mismatches such as `PATCH /admin/staff`, wholly unregistered Administrator_Paths, encoded path variants, and custom HTTP methods. Assert Staff receives HTTP 403 before CSRF/controller/404 handling for every Administrator_Path method, with controller, service, audit, and mutation spies proving denial has no side effect beyond permitted session-activity bookkeeping.

  - [ ]* 13.3 Write property test for permission-derived navigation
    - **Property 26: Navigation exactly reflects server permissions**
    - **Validates: Requirements 10.6**
    - Create `test/property/navigation-permissions.property.spec.ts` with at least 100 generated roles, pages, and permission maps.

  - [ ]* 13.4 Add route authorization integration tests
    - Create `test/integration/auth/authorization.spec.ts` only after tasks 16.1 through 16.4 have completed every layout, page, and landing view. Cover public, common, own-password, Admin, restricted, and unauthenticated access for each registered route and relevant HTTP method, including default denial and no handler invocation.
    - Exercise `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`, and a custom method such as `PROPFIND`. Distinguish registered route/method pairs, method mismatches on an otherwise registered Administrator_Path such as `PATCH /admin/staff`, wholly unregistered Administrator_Paths such as `DELETE /admin/unregistered`, and encoded path variants.
    - For authenticated Staff, assert HTTP 403 for every exercised Administrator_Path/method combination, including unsupported methods and requests without CSRF tokens, before controller or 404 handling. Use controller/service/audit spies and persistent-state snapshots to prove no controller invocation and no account, role, business-state, or Audit_Event mutation; permit only the designed session-activity bookkeeping.
    - For unauthenticated and restricted sessions, assert no protected content and the specified login redirect or HTTP 403 behavior for every exercised method. For an authenticated Admin, assert an unsupported method on a method-mismatched or unregistered Administrator_Path reaches the normal generic HTTP 404 without route-specific CSRF interception.
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.7, 10.8, 13.9_

- [x] 14. Implement staff administration, initial Admin bootstrap, and audit querying
  - [x] 14.1 Create the transactional staff-account service
    - Create `src/staff/staff.service.ts` and `src/staff/staff-account.entity.ts` support for canonical NFKC/lowercase login identifiers, trimmed display values, allowlisted roles/statuses, unique identifiers, and initial-password state.
    - Implement creation, display-name edits, role assignment, activation/deactivation, and Administrator password reset. Hash passwords before short transactions, map duplicates to HTTP 409, and enforce the last-active-Administrator rule with database locking.
    - Default new accounts to the `Staff` role and active status. Require an explicit confirmed intent before deactivation, demotion, or Administrator password reset; an unconfirmed or cancelled request must return the confirmation view or staff page without any state change.
    - Deactivation and role changes must revoke all affected sessions before commit; password reset must set `must_change_password=true` and revoke all target sessions. Write staff audit events in the same transaction.
    - _Requirements: 5.1, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 5.11, 6.7, 7.8, 10.7, 11.15, 11.17, 12.5, 12.7_

  - [x] 14.2 Create staff-account DTOs, controller, and routes
    - Create `src/staff/staff-account.dto.ts` and `src/staff/staff.controller.ts` for `GET /admin/staff`, `GET /admin/staff/new`, `POST /admin/staff`, `GET /admin/staff/:id/edit`, `POST /admin/staff/:id`, and `POST /admin/staff/:id/password`.
    - Use explicit allowlisted create/update/action intents for display name, role, active/deactivated status, and password reset. Reject unknown fields, invalid identifiers, roles, statuses, and UUIDs with HTTP 400 and no mutation.
    - Separate unconfirmed deactivation, demotion, and password-reset intents from their confirmed execution intents. Require the confirmed intent and valid CSRF token before invoking a mutation, and make cancellation a non-mutating route.
    - Return HTTP 409 for duplicate normalized identifiers and last-active-Administrator conflicts while preserving existing state.
    - Attach `@Roles(StaffRole.Admin)` to every staff-account route. The method-agnostic Administrator_Path middleware is defense in depth, not a substitute for explicit route permission metadata.
    - _Requirements: 5.2, 5.5, 5.6, 5.7, 5.8, 5.9, 9.1, 10.4, 11.15, 11.17, 11.19, 12.1, 12.2_

  - [x] 14.3 Create the one-time initial Administrator bootstrap command
    - Create `src/cli/bootstrap-admin.ts` and wire `npm run bootstrap:admin` to validate `INITIAL_ADMIN_LOGIN`, `INITIAL_ADMIN_PASSWORD`, and `INITIAL_ADMIN_DISPLAY_NAME` before opening a transaction.
    - Lock the singleton bootstrap-state row, verify that no Staff_Account exists, create one active Admin with a hashed password and required password change, and mark completion atomically.
    - If any account exists, make no changes and report bootstrap unavailable. Never expose this capability through an HTTP route.
    - _Requirements: 5.2, 5.3, 5.4, 5.8, 6.1_

  - [x] 14.4 Implement Administrator audit filtering
    - Extend `src/audit/audit.service.ts` with parameterized date-range, actor, action, and outcome filters and create `src/audit/audit.controller.ts` for `GET /admin/audit`.
    - Require explicit Admin permission, validate filter DTOs, and return exactly events matching all supplied filters without exposing secret metadata.
    - Attach `@Roles(StaffRole.Admin)` to `GET /admin/audit`; do not rely on the Administrator_Path middleware as the route's only permission metadata.
    - _Requirements: 10.4, 12.3, 12.6, 12.8_

  - [ ]* 14.5 Write property test for bootstrap preservation
    - **Property 2: Bootstrap preserves a non-empty account store**
    - **Validates: Requirements 5.4**
    - Create `test/property/bootstrap-preservation.property.spec.ts` with at least 100 generated non-empty account stores and repeated bootstrap attempts.

  - [ ]* 14.6 Write property test for valid account creation
    - **Property 3: Valid account creation produces canonical, restricted-password state**
    - **Validates: Requirements 5.5, 5.8**
    - Create `test/property/account-creation.property.spec.ts` with at least 100 generated valid account inputs.

  - [ ]* 14.7 Write property test for duplicate account conflicts
    - **Property 4: Duplicate normalized identifiers are atomic conflicts**
    - **Validates: Requirements 5.6**
    - Create `test/property/account-duplicate.property.spec.ts` with at least 100 generated canonically equivalent identifiers.

  - [ ]* 14.8 Write property test for last-Administrator preservation
    - **Property 5: The last active Administrator is preserved**
    - **Validates: Requirements 5.9**
    - Create `test/property/last-admin.property.spec.ts` with at least 100 generated account collections with exactly one active Admin.

  - [ ]* 14.9 Write property test for access revocation
    - **Property 6: Deactivation and role changes revoke access**
    - **Validates: Requirements 5.10, 5.11, 7.8, 10.7**
    - Create `test/property/account-access-revocation.property.spec.ts` with at least 100 generated accounts and session collections.

  - [ ]* 14.10 Write property test for input allowlisting
    - **Property 30: Invalid allowlisted input is rejected without mutation**
    - **Validates: Requirements 12.1, 12.2**
    - Create `test/property/input-allowlist.property.spec.ts` with at least 100 generated valid/invalid form payloads, unknown fields, roles, statuses, and identifiers.

  - [ ]* 14.11 Write property test for parameterized queries
    - **Property 31: Request values remain data in database queries**
    - **Validates: Requirements 12.3**
    - Create `test/property/query-parameterization.property.spec.ts` with at least 100 generated SQL-metacharacter strings and repository spies or a disposable MySQL schema.

  - [ ]* 14.12 Write property test for audit filters
    - **Property 34: Audit filters return exactly the matching events**
    - **Validates: Requirements 12.8**
    - Create `test/property/audit-filters.property.spec.ts` with at least 100 generated event collections and combined valid filters.

  - [ ]* 14.13 Add staff, bootstrap, and audit integration tests
    - Create `test/integration/staff/staff-administration.spec.ts`, `test/integration/cli/bootstrap-admin.spec.ts`, and `test/integration/audit/audit-controller.spec.ts` only after tasks 16.1 through 16.4 have completed every layout, partial, page, and landing view used by staff and audit rendering.
    - Cover empty/non-empty/concurrent bootstrap, unique constraints, last-Admin locking, account CRUD actions, password reset, session revocation, transaction rollback, Admin-only audit filters, and parameterized search/filter values.
    - Verify new-account defaults and that unconfirmed or cancelled deactivation, demotion, and Administrator password-reset requests leave all persistent state unchanged.
    - _Requirements: 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 5.11, 11.15, 11.17, 12.1, 12.2, 12.3, 12.7, 12.8_

- [x] 15. Checkpoint - Verify accounts and security behavior
  - Ensure all tests pass, ask the user if questions arise.

- [x] 16. Complete responsive Handlebars pages and browser-level verification
  - [x] 16.1 Complete the authenticated application layout and landing page
    - Update `views/layouts`, shared partials, and the authenticated landing view with product name, current display name, current role, permission-derived navigation, current-page indication, main content, text feedback, and CSRF-protected logout.
    - Register the authenticated landing route with `@Roles(StaffRole.Admin, StaffRole.Staff)` and build its navigation from the server-side permission-derived navigation policy; do not leave the landing route without explicit permission metadata.
    - Give each page exactly one visually dominant Primary_Action. Use `Change password` on Staff landing pages and `Manage staff` on Admin landing pages; keep other actions secondary.
    - Use the approved plain-language navigation labels and visible `Menu` disclosure text at narrow widths. Expose essential actions as visible text-labeled controls without hover or icon-only interaction.
    - Keep Staff-only pages out of Staff navigation, use escaped user values, and provide no later-phase links or content.
    - _Requirements: 10.6, 11.3, 11.4, 11.8, 11.9, 11.11, 11.12, 11.13, 11.18, 11.19, 13.6_

  - [x] 16.2 Build login, logout, and password-change pages
    - Create `views/auth/login.hbs`, `views/auth/logout.hbs`, and `views/auth/password.hbs` with CSRF hidden inputs, programmatic labels, suitable autocomplete values, field errors, error summaries, text feedback, and preserved safe non-password values.
    - Use `Sign in`, `Sign out`, and `Save new password` as the respective Primary_Actions, with short plain-language instructions and no security jargon. Keep secondary actions visually secondary.
    - Ensure ordinary HTML form submission works without JavaScript and restricted sessions can reach only password change and logout.
    - _Requirements: 6.4, 6.5, 7.9, 9.4, 11.1, 11.3, 11.7, 11.8, 11.9, 11.11, 11.12, 11.15, 11.16, 11.18, 11.19, 11.20_

  - [x] 16.3 Build staff-account administration pages
    - Create `views/staff/list.hbs`, `views/staff/new.hbs`, and `views/staff/edit.hbs` for account creation, display-name editing, role assignment, activation/deactivation, and Administrator password reset.
    - Use `Add staff member` as the list Primary_Action and `Save changes` as the edit Primary_Action. Show only fields needed for the current task, default new accounts to `Staff` and active status, and preserve safe entries after errors.
    - Add server-rendered confirmation views for deactivation, demotion, and Administrator password reset. Name the affected staff member, state the access consequence, and provide labeled cancel and confirm actions; the initial request must not mutate state.
    - Use allowlisted named actions, escaped values, labels, text errors, keyboard-accessible confirmation enhancement, and responsive record/table layouts. Never render password hashes or existing passwords.
    - _Requirements: 5.5, 5.7, 5.8, 9.1, 11.1, 11.3, 11.5, 11.6, 11.7, 11.8, 11.9, 11.11, 11.12, 11.15, 11.16, 11.17, 11.18, 11.19, 11.20_

  - [x] 16.4 Build the Administrator audit page
    - Create `views/audit/list.hbs` with date-range, actor, action, and outcome filters, escaped event data, labeled controls, text feedback, and responsive results.
    - Use `Activity log` as the page title and `Show activity` as the single Primary_Action. Keep filter labels short and familiar, request no unnecessary filters, and provide a visible labeled way to clear filters.
    - Render only allowlisted audit metadata and no password, session, CSRF, cookie, SQL, or credential values.
    - _Requirements: 11.5, 11.6, 11.7, 11.8, 11.9, 11.11, 11.12, 11.15, 11.18, 11.19, 11.20, 12.6, 12.8_

  - [ ]* 16.5 Write property test for authenticated layout elements
    - **Property 27: Authenticated layouts contain the required common elements**
    - **Validates: Requirements 11.4**
    - Create `test/property/layout-elements.property.spec.ts` with at least 100 generated staff accounts and roles.

  - [ ]* 16.6 Add server-rendered UI integration tests
    - Create `test/integration/ui/pages.spec.ts` for every required page, role-specific navigation/content, CSRF hidden fields, labels, validation summaries, success/error text, escaped user values, safe redirects, and no later-phase content.
    - Assert exactly one Primary_Action per page, approved plain-language labels and instructions, current-page navigation, safe form preservation, minimal/defaulted fields, and confirmation before deactivation, demotion, or Administrator password reset.
    - _Requirements: 10.6, 11.1, 11.3, 11.4, 11.7, 11.8, 11.9, 11.11, 11.12, 11.13, 11.15, 11.16, 11.17, 11.18, 11.19, 13.6, 13.7_

  - [ ]* 16.7 Add Playwright responsive and accessibility tests
    - Create `test/browser/responsive-accessibility.spec.ts` for Chromium at 320 and 1280 CSS pixels, covering login, both roles, staff administration, audit filters, keyboard/focus order, visible focus, labels, text feedback, wrapping, and no page-level horizontal overflow.
    - Assert every navigation link, form control, and action control has a target of at least 44 by 44 CSS pixels with no overlapping targets; verify the visible `Menu` label, current-page navigation, no hover-only or icon-only essential actions, and exactly one Primary_Action per page.
    - Exercise every Phase 1 browser operation with ordinary form submissions, verify Staff pages are absent from Staff navigation, and confirm validation preserves safe entries and destructive actions require explicit confirmation.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.11, 11.13, 11.14, 11.15, 11.16, 11.17, 11.18, 11.19, 11.20, 13.1, 13.2_

  - [ ]* 16.8 Add Playwright browser-level authorization tests
    - Create `test/browser/authorization.spec.ts` after tasks 16.1 through 16.4, proving Staff users receive HTTP 403 and no account, role, business-state, or audit-state change for direct Admin URL and form requests using supported HTTP methods.
    - Use Playwright's browser and request contexts with authenticated cookies to exercise `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`, and a custom method such as `PROPFIND`. Cover registered route/method pairs, method mismatches such as `PATCH /admin/staff`, wholly unregistered Administrator_Paths such as `DELETE /admin/unregistered`, and requests without CSRF tokens. Browser forms may exercise GET/POST; use the request context for other methods.
    - Prove each exercised Staff Administrator_Path/method combination receives HTTP 403 before a public 404, unauthenticated users are redirected to login without protected page content, and restricted sessions reach only password change/logout and receive HTTP 403 for Administrator_Paths.
    - Prove an authenticated Admin requesting an unsupported method on a method-mismatched or unregistered Administrator_Path receives the normal generic HTTP 404 without route-specific CSRF interception. Prove representative non-Administrator later-phase URLs return HTTP 404 without later-phase content.
    - _Requirements: 10.3, 10.4, 10.5, 10.8, 13.2, 13.7, 13.9_

  - [ ]* 16.9 Write property test for one obvious next step
    - **Property 36: Each Phase 1 screen has one obvious next step**
    - **Validates: Requirements 11.11, 11.13, 11.19**
    - Create `test/property/ui-primary-actions.property.spec.ts` with at least 100 generated page, role, navigation, and action states.

  - [ ]* 16.10 Write property test for plain-language copy
    - **Property 37: Staff-facing copy is short and non-technical**
    - **Validates: Requirements 11.12, 11.18**
    - Create `test/property/ui-plain-language.property.spec.ts` with at least 100 generated pages and outcomes; assert approved vocabulary, word limits, jargon exclusion, and text outcomes.

  - [ ]* 16.11 Write property test for forgiving forms
    - **Property 38: Forms minimize work and preserve safe entries**
    - **Validates: Requirements 11.15, 11.16**
    - Create `test/property/ui-forgiving-forms.property.spec.ts` with at least 100 generated valid and invalid submissions, including passwords, unknown fields, and safe values that must survive errors.

  - [ ]* 16.12 Write property test for disruptive-action confirmation
    - **Property 39: Disruptive staff actions require informed confirmation**
    - **Validates: Requirements 11.17**
    - Create `test/property/ui-destructive-confirmation.property.spec.ts` with at least 100 generated target accounts and deactivation, demotion, and Administrator password-reset requests.

  - [ ]* 16.13 Perform task-based usability verification without training
    - After the automated UI and browser suites pass, create `test/usability/phase-1-usability-protocol.md` and `docs/phase-1-usability-verification.md`.
    - Recruit at least five anonymous Usability_Participants representing the intended range of staff computer experience, including limited computer experience. Provide no product-specific training, step-by-step help, or terminology coaching; give only task goals and visible interface guidance.
    - Cover sign in, own-password change, sign out, staff-account creation, staff-account editing, deactivation with confirmation, Administrator password reset, and audit filtering. Record anonymous completion, help requests, errors, recovery, and comprehension without recording real credentials or security tokens.
    - Require at least 80 percent unassisted completion for each Core_Phase_1_Workflow and zero Critical_Usability_Errors. Treat completion time as diagnostic, not a pass/fail threshold, and draw conclusions from observed performance rather than participant age.
    - _Requirements: 11.12, 11.18, 11.19, 11.20, 13.10, 13.11, 13.12_

- [ ] 17. Perform final Phase 1 verification and enforce the delivery boundary
  - [ ]* 17.1 Write the cross-surface secret-exclusion property test
    - **Property 35: Secrets are excluded from observable artifacts**
    - **Validates: Requirements 6.9, 7.10, 12.6**
    - Create `test/property/secret-exclusion.property.spec.ts` with at least 100 generated passwords, hashes, session identifiers, CSRF tokens, cookie values, and database credentials across HTML, URLs, logs, audit records, and errors.

  - [ ]* 17.2 Add delivery smoke and Phase 1 boundary tests
    - Create `test/delivery/phase-1-boundary.spec.ts` to verify the fixed dependency inventory, `.env.example` completeness, compiled direct-Node startup with `synchronize:false`, absence of automatic HTTP migrations, and single-execution build/test commands.
    - Inspect the migrated schema, entities, modules, routes, forms, templates, and navigation to prove all later-phase business artifacts and prohibited infrastructure are absent and representative later-phase URLs return HTTP 404.
    - Verify the usability protocol and report exist, include at least five untrained participants, record at least 80 percent unassisted completion for every Core_Phase_1_Workflow with zero Critical_Usability_Errors, and make no age-based usability claim.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 3.3, 4.2, 13.3, 13.5, 13.6, 13.7, 13.8, 13.10, 13.11, 13.12_

  - [ ]* 17.3 Add the final Phase 1 verification harness
    - Add the `"verify:phase1": "node test/delivery/phase-1-verification.cjs"` package script and create the script as a standalone Node harness, not a Jest or Playwright test, plus any required fixtures. Invoke it only through `npm run verify:phase1` so the harness is not discovered recursively by the test runner.
    - The harness executes the documented `npm run build`, `npm test -- --runInBand`, `npm run test:browser`, migration-status, and migration-run commands once against disposable test configuration. Playwright is invoked only through `npm run test:browser`, whose package script is `playwright test`, so the browser suite executes once and exits.
    - Verify both empty-database and populated-database migration fixtures, the complete Phase 1 schema, and the requirements traceability areas in the design. Confirm the usability report records the required participant coverage, per-workflow unassisted completion, and zero Critical_Usability_Errors without rerunning human sessions or making age-based claims. Do not run deployment, production hardening, or later-phase behavior.
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.8, 13.10, 13.11, 13.12_

- [x] 18. Final checkpoint - Complete Phase 1 verification
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional test-related sub-tasks for implementation scheduling and may be deferred during an MVP iteration. A coding agent must not implement an optional sub-task unless it is selected. Optional markers do not waive acceptance: Phase 1 sign-off requires every documented unit, integration, property, browser, and delivery test to exist and pass, as required by Requirements 13.1 and 13.3 and the design's Phase 1 completion checks.
- Every correctness property has its own optional property-test task. Each property test uses `fast-check`, runs at least 100 generated cases, and includes the title tag `Feature: room-booking-guest-management, Property N: <property title>`.
- Property tests use fake clocks where time matters and in-memory fakes for pure logic. MySQL constraints, transactions, real cookies, and real rendering also receive focused integration or browser tests. Touch-target measurement and untrained participant usability are browser/usability checks rather than property tests.
- Simplicity acceptance uses observed task performance by at least five untrained Usability_Participants. It never infers usability from age and does not treat the `8 year old` wording as a substitute for representative staff testing.
- Database integration tests use disposable schemas only. Empty and unrelated populated fixtures must prove that migrations are additive and preserve existing rows and values.
- Existing source conflicts, destructive migration requirements, or any request to add later-phase business functionality stop the affected task for manual resolution.
- Checkpoints and top-level epics are not graph nodes. The graph contains every incomplete decimal leaf task exactly once, including optional tests.
- Route tasks 12.2, 14.2, and 14.4 complete before authorization and query-property tests 13.2, 13.3, and 14.11. View task 16.1 and view tasks 16.2 through 16.4 complete before any view-dependent HTTP or browser test. Tasks 16.5 through 16.12 run only after those views exist. Task 16.13 starts only after automated UI/browser tests 16.6 through 16.8 pass, and authentication, authorization, staff, and audit HTTP integration tasks 12.9, 13.4, and 14.13 run in the following wave after tasks 16.1 through 16.4 and the view-focused tests.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3", "2.1", "2.2"] },
    { "id": 3, "tasks": ["2.3", "2.4", "3.1"] },
    { "id": 4, "tasks": ["2.5", "3.2", "5.1", "5.2"] },
    { "id": 5, "tasks": ["3.3", "5.3", "5.5"] },
    { "id": 6, "tasks": ["3.4", "5.4", "5.6", "6.1", "7.1", "9.1", "11.1"] },
    { "id": 7, "tasks": ["3.5", "6.2", "6.3", "6.4", "7.2", "8.1", "9.2", "9.3", "9.4", "9.5", "9.6", "9.7", "11.2", "11.3", "11.4"] },
    { "id": 8, "tasks": ["7.3", "7.4", "7.5", "7.6", "8.2", "8.3", "8.4", "12.1", "13.1", "14.1", "14.3"] },
    { "id": 9, "tasks": ["12.2", "14.2", "14.4", "14.5", "14.6", "14.7", "14.8", "14.9"] },
    { "id": 10, "tasks": ["12.3", "12.4", "12.5", "12.6", "12.7", "12.8", "13.2", "13.3", "14.10", "14.11", "14.12", "16.1"] },
    { "id": 11, "tasks": ["16.2", "16.3", "16.4"] },
    { "id": 12, "tasks": ["16.5", "16.6", "16.7", "16.8", "16.9", "16.10", "16.11", "16.12"] },
    { "id": 13, "tasks": ["12.9", "13.4", "14.13", "16.13"] },
    { "id": 14, "tasks": ["17.1", "17.2"] },
    { "id": 15, "tasks": ["17.3"] }
  ]
}
```
