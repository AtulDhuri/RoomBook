# Design Document

## Overview

This design defines the Phase 1 implementation of the Room Booking and Guest Management System. Phase 1 delivers one server-rendered NestJS TypeScript application with secure staff access, MySQL persistence, database migrations, staff-account administration, audit events, and a responsive Handlebars/Bootstrap 5 interface.

The design covers Requirements 1 through 13. Requirements 14 through 21 remain later-phase scope. Phase 1 contains no Room, Guest, Booking, Food_Requirement, Invoice, Payment, PDF invoice, CSV export, dashboard, or report entities, routes, forms, services, templates, or navigation entries.

### Design Goals

- Preserve existing source files and database rows by inspecting the workspace and using additive migrations only.
- Keep the deployment and development topology to one Node.js process and one MySQL database.
- Keep all staff and Administrator operations available through the browser UI.
- Enforce authentication, authorization, CSRF validation, and input validation on the server.
- Store passwords, sessions, login throttling state, staff accounts, bootstrap state, and audit events in MySQL.
- Make security decisions independently of browser controls, cookie attributes, or hidden navigation.
- Provide deterministic build, test, migration, and one-time Administrator bootstrap commands.
- Make every Phase 1 screen self-explanatory for hotel staff with limited computer experience through one clear primary action, plain language, obvious navigation, forgiving forms, and explicit confirmation of disruptive actions.
- Verify simplicity through observed unassisted task completion by representative participants, not through participant age.

### Workspace Inspection and Integration Findings

At design time, the workspace contains only `.kiro/specs/room-booking-guest-management/` with `requirements.md` and `.config.kiro`. No application manifest, source directory, environment template, migration, public asset directory, or database configuration exists. The implementation plan therefore starts as a greenfield application in `d:\Eraseahue_RoomBooking`.

The implementation must repeat the inspection before writing application files and record the results in `docs/phase-1-repository-inspection.md`. The inspection must cover:

- `package.json`, lockfiles, TypeScript configuration, and existing source directories.
- `.env.example`, `.gitignore`, and database configuration.
- Existing TypeORM entities, data-source files, and migrations.
- Existing Handlebars views, static assets, tests, and documentation.
- The target MySQL schema, table engines, and populated tables when database access is available.

If source files appear before implementation, compatible content is preserved and only Phase 1-required changes are applied. If populated tables appear, Phase 1 uses new additive tables and does not alter or remove existing rows. Any change that would overwrite source content or delete database rows stops and reports the conflicting path or table.

### Fixed Technology Stack

| Concern | Phase 1 choice |
| --- | --- |
| Runtime | Supported Node.js LTS, direct `node` execution |
| Application | One NestJS TypeScript application |
| HTTP adapter | NestJS Express adapter, server-side rendered responses |
| Database | MySQL with InnoDB and `utf8mb4` |
| Persistence | TypeORM repositories and versioned TypeORM migrations |
| Views | Handlebars layouts and partials with escaped output |
| Browser assets | Bootstrap 5 CSS/JavaScript and small vanilla JavaScript files served by NestJS |
| Password hashing | Argon2id through the `argon2` package |
| Validation | `class-validator` and `class-transformer` DTO validation |
| Unit/integration tests | Jest and Supertest |
| Property tests | `fast-check` with at least 100 generated cases per property |
| Browser tests | Playwright using Chromium, mobile and desktop viewports |
| Package commands | npm scripts for build, single-run tests, migrations, and bootstrap |

The Phase 1 dependency set excludes React, Angular, Next.js, Vite, Redis, WebSockets, background workers, separate frontend/backend applications, mandatory Docker, paid APIs, PDFKit, and CSV business modules. Development and test dependencies do not introduce a second runtime application.

## Architecture

### Runtime Topology

```text
Browser
  |
  | HTTP, Session_Cookie, URL-encoded forms
  v
NestJS HTTP listener
  |-- Request ID, body limits, security headers
  |-- Session middleware
  |-- CSRF guard for state-changing requests
  |-- Authentication and role-authorization guards
  |-- DTO validation and controllers
  |-- Application services and transactions
  |-- Handlebars renderer + Bootstrap 5/vanilla JavaScript
  v
TypeORM repositories and migrations
  |
  v
MySQL / InnoDB (utf8mb4)
```

The same NestJS application serves HTML and static assets. There is no API server, SPA runtime, WebSocket channel, Redis dependency, queue, worker, or separate frontend build. PDF and CSV behavior is not registered.

### Application Modules

```text
src/
  main.ts
  app.module.ts
  config/
    app-config.ts
    env.validation.ts
  database/
    data-source.ts
    migrations/
  common/
    http/
    security/
    validation/
    views/
  auth/
    auth.controller.ts
    auth.service.ts
    password.service.ts
    session.service.ts
    session.middleware.ts
    csrf.service.ts
    csrf.guard.ts
    login-rate-limit.service.ts
    authentication.guard.ts
    roles.guard.ts
    admin-path-authorization.middleware.ts
  staff/
    staff.controller.ts
    staff.service.ts
    staff-account.entity.ts
    staff-account.dto.ts
  audit/
    audit.controller.ts
    audit.service.ts
    audit-event.entity.ts
  cli/
    bootstrap-admin.ts
views/
  layouts/
  partials/
  auth/
  staff/
  audit/
  errors/
public/
  css/
  js/
  vendor/
test/
  unit/
  integration/
  browser/
docs/
  phase-1-repository-inspection.md
  database-operations.md
```

`AppModule` imports only configuration, database, authentication, staff, audit, common web support, and a final not-found handler. No placeholder module is created for a later phase.

### Startup and CLI Boundaries

HTTP startup performs the following sequence:

1. Load environment values without logging them.
2. Validate the complete configuration before opening the HTTP listener.
3. Create the TypeORM data source with `synchronize: false`.
4. Verify the MySQL connection and fail safely if it is unavailable.
5. Register middleware, guards, Handlebars, static assets, and routes.
6. Start listening on the validated HTTP port.

HTTP startup does not run migrations, run the Administrator bootstrap, or create schema implicitly. Migrations are an explicit operator action.

The supported command surface is:

| Command | Purpose |
| --- | --- |
| `npm run build` | Compile TypeScript and copy views, migrations, and static assets into `dist` |
| `npm test -- --runInBand` | Run Jest unit and integration tests once |
| `npm run test:browser` | Run Playwright browser tests once through the `playwright test` package script |
| `npm run migration:show` | Show pending and executed migrations |
| `npm run migration:run` | Apply pending migrations in version order |
| `npm run migration:revert` | Revert the last migration when an operator explicitly requests it |
| `npm run bootstrap:admin` | Create the initial Administrator only when the account store is empty |
| `npm run verify:phase1` | Run the standalone final verification harness without recursively invoking the test suite |

The required test package scripts are `"test": "jest"` and `"test:browser": "playwright test"`. The documented commands are `npm test -- --runInBand` for Jest and `npm run test:browser` for Playwright. Both commands execute their suites once and exit.

`docs/database-operations.md` documents migration status, migration execution, and a restorable `mysqldump --single-transaction` backup before production migration. Database credentials are supplied through a protected MySQL option file or environment, not placed in command history.

### Request Pipeline

The HTTP pipeline has a fixed order:

1. Disable Express's `X-Powered-By` header and enforce a 16 KiB URL-encoded body limit.
2. Attach a random request correlation ID that is safe to log.
3. Add browser security headers to HTML responses.
4. Read only the session cookie, validate its lexical form, compute the keyed session-token lookup hash with the Session_Token_Lookup_Key, and load the matching MySQL session.
5. Reject expired, revoked, malformed, or unknown sessions before protected content is rendered.
6. Apply method-agnostic Administrator_Path authorization using match-all adapter-level middleware registered after session resolution and before Nest route/controller resolution and the terminal not-found boundary.
7. For requests matching a registered `POST`, `PUT`, `PATCH`, or `DELETE` route, validate the session-bound CSRF token before body-specific service work. CSRF route guards are not run for an unmatched method/path combination.
8. Enforce authentication and explicit role permissions. A protected route with no permission metadata is denied.
9. Validate and transform the URL-encoded body or query with a whitelist DTO.
10. Execute the controller and service transaction.
11. If no route matches, invoke the final not-found handler. An Administrator_Path reaches this handler only after the method-agnostic authorization check has allowed the request to continue.
12. Render escaped Handlebars output or a safe error page.

A validation failure never reaches a mutating service. An authorization or CSRF failure never invokes the target controller. The method-agnostic Administrator_Path check never performs business mutations and does not rely on route metadata.

### Browser Route and Permission Inventory

| Route | Access | Purpose |
| --- | --- | --- |
| `GET /login` | Public | Create or reuse an anonymous session and render the login form |
| `POST /login` | Public, CSRF required | Authenticate and establish a full or restricted session |
| `GET /` | `Admin`, `Staff` | Authenticated landing page |
| `GET /logout` | `Admin`, `Staff`, restricted | Render a Handlebars logout confirmation form |
| `POST /logout` | `Admin`, `Staff`, restricted, CSRF required | Revoke the current session and clear the cookie |
| `GET /account/password` | `Admin`, `Staff`, restricted | Render the caller's password-change form |
| `POST /account/password` | `Admin`, `Staff`, restricted, CSRF required | Change the caller's password |
| `GET /admin/staff` | `Admin` | List staff accounts |
| `GET /admin/staff/new` | `Admin` | Render the new-account form |
| `POST /admin/staff` | `Admin`, CSRF required | Create a staff account |
| `GET /admin/staff/:id/edit` | `Admin` | Render display name, role, status, and reset controls |
| `POST /admin/staff/:id` | `Admin`, CSRF required | Update display name, role, or active status |
| `POST /admin/staff/:id/password` | `Admin`, CSRF required | Set an initial password and require a password change |
| `GET /admin/audit` | `Admin` | Filter audit events by date range, actor, action, and outcome |
| Any `Administrator_Path` with no route registered for the requested method | Method-agnostic authentication/authorization, then Admin-only not-found behavior | Staff and restricted sessions receive HTTP 403; unauthenticated requests receive no protected content; Admin requests continue to the generic HTTP 404 handler |
| Any other unlisted route or method | Public not-found behavior | Render the generic HTTP 404 page without later-phase content |

Activation and deactivation are separate allowlisted intents on the staff edit form and map to explicit controller actions. No route accepts an arbitrary entity property name.

## Components and Interfaces

### Configuration Component

The configuration component produces an immutable typed object. It validates values before the rest of the application is constructed.

```ts
export interface AppConfig {
  nodeEnv: "development" | "test" | "production";
  port: number;
  database: {
    host: string;
    port: number;
    username: string;
    password: string;
    database: string;
  };
  session: {
    secret: string;
    idleTimeoutSeconds: number;
    absoluteTimeoutSeconds: number;
    cookieSecure: boolean;
  };
  loginRateLimit: {
    accountIpMaxFailures: number;
    ipMaxFailures: number;
    windowSeconds: number;
  };
}
```

Required settings are:

| Setting | Validation |
| --- | --- |
| `NODE_ENV` | One of `development`, `test`, `production` |
| `PORT` | Positive integer from 1 through 65535 |
| `DB_HOST`, `DB_NAME`, `DB_USERNAME`, `DB_PASSWORD` | Non-empty strings; values are never logged |
| `DB_PORT` | Positive integer from 1 through 65535 |
| `SESSION_SECRET` | Non-empty; at least 32 UTF-8 bytes when `NODE_ENV=production` |
| `SESSION_IDLE_TIMEOUT_SECONDS` | Positive integer; default 1800 |
| `SESSION_ABSOLUTE_TIMEOUT_SECONDS` | Positive integer; default 43200 |
| `COOKIE_SECURE` | Literal `true` or `false`; must be `true` in production |
| `LOGIN_ACCOUNT_IP_MAX_FAILURES` | Positive integer; default 5 |
| `LOGIN_IP_MAX_FAILURES` | Positive integer; default 20 |
| `LOGIN_RATE_LIMIT_WINDOW_SECONDS` | Positive integer; default 900 |

Positive-integer parsing uses a decimal-string allowlist followed by a safe-integer range check. It rejects `0`, negative values, fractions, exponent notation, whitespace-padded numbers, `NaN`, and infinity. Defaults apply only when an override is absent, not when it is invalid.

`SESSION_SECRET` is server-side key material, not a session identifier, cookie value, or CSRF secret. At startup, the configuration component uses HKDF-SHA256 with the fixed application/context label `room-booking-system/session-token-lookup/v1` to derive the 32-byte `Session_Token_Lookup_Key`. Only that derived key is injected into `SessionService`; the raw `SESSION_SECRET` is not passed to session code or used directly as an HMAC key. `SessionService` computes `HMAC-SHA256(Session_Token_Lookup_Key, rawSessionToken)` and stores only the resulting 32-byte lookup hash. The raw session token remains an independent 32-byte cryptographically random value, and each session's CSRF secret remains an independent 32-byte cryptographically random value. The application-wide secret is never placed in a cookie, HTML, URL, log, Audit_Event, or database row, and the session lookup has no unkeyed-hash fallback.

Changing `SESSION_SECRET` makes existing keyed lookup hashes unresolvable and therefore invalidates all existing sessions. Operators must treat secret rotation as a forced logout and must not attempt to recover raw session tokens. The derived lookup key is held only in process memory.

`INITIAL_ADMIN_LOGIN`, `INITIAL_ADMIN_PASSWORD`, and `INITIAL_ADMIN_DISPLAY_NAME` are read only by the bootstrap command. The normal HTTP process does not require or expose these values. The bootstrap command validates the login identifier, display name, and 12-to-128-character password before opening a transaction.

`.env.example` contains every required setting with non-secret placeholders. `.gitignore` excludes `.env`, local environment variants, credential files, database dumps, coverage output, and Playwright reports.

### Database and Migration Component

`src/database/data-source.ts` exports the same TypeORM data-source configuration used by the application, migration CLI, and bootstrap CLI. It sets:

- `type: "mysql"`.
- `synchronize: false`.
- `migrationsRun: false`.
- `charset: "utf8mb4"` and a `utf8mb4` collation supported by the selected MySQL version.
- UTC date handling and parameterized repository queries.
- Explicit migration classes rather than runtime migration discovery from arbitrary paths.

TypeORM records successful migrations only after their `up` methods finish. A failed migration stops the run and reports the migration class and database error. MySQL DDL can cause implicit commits, so the documentation requires a backup and manual inspection after a failure rather than claiming that all DDL is atomically reversible.

### Password Component

The password service has two operations:

```ts
export interface PasswordService {
  hash(plaintext: string): Promise<string>;
  verify(encodedHash: string, plaintext: string): Promise<boolean>;
  needsRehash(encodedHash: string): boolean;
}
```

`hash` delegates salt generation to Argon2id and uses:

- `memoryCost: 19456` KiB or a reviewed higher value.
- `timeCost: 2` or a reviewed higher value.
- `parallelism: 1`.
- A unique cryptographically random salt per invocation.

Only the encoded Argon2id string, which includes algorithm, parameters, salt, and hash, is persisted. Plaintext passwords are never trimmed, normalized, logged, or included in error metadata. Password length counts Unicode code points and permits 12 through 128 inclusive.

For an unknown login identifier, authentication verifies against a precomputed dummy Argon2id hash. This keeps the failure path structurally similar without revealing whether an account exists.

### Authentication Service

`AuthService` coordinates login, logout, password changes, and session mode:

```ts
export interface AuthService {
  login(input: LoginCommand, context: RequestContext): Promise<LoginResult>;
  logout(sessionId: string, context: RequestContext): Promise<void>;
  changePassword(input: PasswordChangeCommand, context: RequestContext): Promise<void>;
}
```

`LoginResult` distinguishes `authenticated`, `passwordChangeRequired`, `invalidCredentials`, and `rateLimited`. Controllers map these results to fixed responses. The service never returns password hashes, account-status details, session IDs for display, or rate-limit internals to templates.

Login succeeds only for an active account. A full session is created when `must_change_password` is false. A restricted session is created when the flag is true. A restricted session can access only password change and logout.

### Session Service

The session service owns token generation, MySQL persistence, expiry, rotation, activity updates, and revocation:

```ts
export interface SessionService {
  createAnonymous(context: RequestContext): Promise<SessionIssue>;
  rotateToStaffSession(
    anonymousToken: string,
    accountId: string,
    restricted: boolean,
    context: RequestContext
  ): Promise<SessionIssue>;
  resolve(rawToken: string, now: Date): Promise<ResolvedSession | null>;
  revokeCurrent(sessionId: string, context: RequestContext): Promise<void>;
  revokeAllForAccount(accountId: string, reason: string): Promise<void>;
  revokeOtherSessions(accountId: string, currentSessionId: string, reason: string): Promise<void>;
}
```

Session identifiers contain 32 random bytes encoded as base64url, providing 256 bits of randomness. The raw identifier exists only in the cookie and request-local memory. The session module receives only the derived Session_Token_Lookup_Key from configuration, never the raw `SESSION_SECRET`. MySQL stores `HMAC-SHA256(Session_Token_Lookup_Key, rawIdentifier)` in a `BINARY(32)` unique column; neither the raw identifier nor an unkeyed identifier hash is stored. Internal session primary keys are UUIDs and are not exposed.

A session is valid only when all of these conditions hold:

- `revoked_at` is null.
- `now < last_activity_at + idleTimeout`.
- `now < absolute_expires_at`.
- A staff session references an active staff account.

Every valid request updates `last_activity_at`. Expired and revoked records are removed opportunistically during login and session creation after a short retention period. There is no cleanup worker.

### CSRF Component

Each session has a random 32-byte server-side CSRF secret. The form token is:

```ts
base64url(HMAC-SHA256(session.csrfSecret, session.publicTokenId))
```

`publicTokenId` is a random, non-secret session identifier stored separately from the cookie-token hash. The token is associated with exactly one server-side session and can be recomputed without storing the raw token. Validation uses a constant-time comparison. Authentication creates a new session, a new secret, and therefore a new token.

The token is rendered in a hidden `_csrf` input using escaped Handlebars output. State-changing requests accept the token only from the URL-encoded body, not from the URL. The CSRF guard is bound to registered state-changing routes, not to arbitrary method/path combinations that reach the final 404 handler. Missing, malformed, foreign-session, or mismatched tokens on those registered routes produce HTTP 403 before the controller. SameSite cookies are a second layer, not the CSRF mechanism.

### Login Rate-Limit Component

The rate-limit service uses MySQL because no Redis or worker is available:

```ts
export interface LoginRateLimitService {
  checkAndRecordFailure(input: LoginAttemptCommand): Promise<RateLimitDecision>;
  clearAccountIpFailures(normalizedLogin: string, sourceIp: string): Promise<void>;
  assertRequestAllowed(input: LoginAttemptKey): Promise<RateLimitDecision>;
}
```

`login_attempt_records` stores individual failures. `login_rate_limit_buckets` stores a pair bucket keyed by normalized login plus source IP and an IP bucket keyed by source IP. Bucket rows are locked in a deterministic order during failure recording, making threshold updates safe under concurrent requests.

The service follows these rules:

1. Canonicalize the login identifier and source IP before lookup.
2. Start a transaction and lock the pair and IP bucket rows using `SELECT ... FOR UPDATE`.
3. Prune attempt records older than `now - configuredWindow` during login processing.
4. If either bucket has `blocked_until > now`, return HTTP 429 without calling the password verifier.
5. Count failed attempts in the sliding configured window for the pair and source IP.
6. On a password failure, insert an attempt record. When the pair count reaches 5 or the configured override, set the pair bucket's `blocked_until` to `now + window`. When the IP count reaches 20 or the override, set the IP bucket's `blocked_until` to `now + window`.
7. On successful authentication, delete failures and the block for that normalized-login/IP pair. IP-wide records for other identifiers remain.
8. Return `Retry-After` as a positive integer number of seconds rounded up from the remaining block.

Source IP is the direct peer address by default. Phase 1 does not trust `X-Forwarded-For`, preventing clients from choosing their own throttle key. Login processing can serialize attempts for one bucket briefly while Argon2id verification runs; this is intentional to preserve the threshold under concurrency. Rate-limited responses do not vary with account existence.

### Method-Agnostic Administrator Path Authorization

`AdminPathAuthorizationMiddleware` in `src/auth/admin-path-authorization.middleware.ts` protects every Administrator_Path independently of route registration. Register session resolution first and this middleware second as match-all `use` handlers on the underlying HTTP adapter, before Nest route/controller initialization and the terminal 404 handler. This adapter-level registration observes every HTTP method, including method mismatches on an otherwise registered path and methods on wholly unregistered Administrator_Paths. A controller guard or route-bound middleware is insufficient because it does not run for those requests.

The middleware evaluates the request pathname, excluding the query string, using the same normalization and case behavior as the HTTP router. It treats the pathname as protected when its raw or safely decoded form equals `/admin` or starts with the `/admin/` segment boundary, so encoded separators cannot bypass the check; malformed percent-encoding fails closed as a protected path. It does not protect similarly prefixed non-Administrator paths such as `/administrator`.

After session resolution, the middleware applies this decision table for every HTTP method, including methods with no registered route:

| Session state | Administrator_Path behavior |
| --- | --- |
| Missing, anonymous, expired, revoked, malformed, or unknown | Redirect to `/login` without protected content; the session layer clears an invalid cookie |
| Restricted session | HTTP 403 with no protected content and no controller invocation; only password change and logout remain available |
| Authenticated `Staff` | HTTP 403 before CSRF handling, controller resolution, or 404 handling |
| Authenticated `Admin` | Continue to route-specific processing; an unmatched method/path combination reaches the normal generic 404 handler |

The middleware invokes no controller, account service, staff mutation, or audit write. Session activity bookkeeping may still occur through the already-running session layer, but the requested resource and all business state remain unchanged. For an authenticated Admin, route metadata and CSRF requirements still apply to registered state-changing routes; the middleware itself grants no route permission. This design ensures that a Staff request such as `PATCH /admin/staff` or `DELETE /admin/unregistered` receives HTTP 403 rather than leaking route-existence information through a public 404, while an Admin request with an unsupported method can receive the same generic 404 as other unmatched paths.

### Authorization Component

Three pieces of metadata are explicit on every controller route: `Public`, `Authenticated`, or `Roles(Admin | Staff)`. A global authentication guard resolves the current server-side session and account. The roles guard then evaluates metadata.

Authorization behavior is:

- Public routes still pass through session and CSRF handling where applicable.
- Authenticated common routes permit both roles.
- Admin routes require `Admin`.
- Restricted sessions permit only password change and logout.
- A registered protected route without explicit role metadata is denied with HTTP 403.
- Staff requests to any Administrator_Path using any HTTP method receive HTTP 403 before service invocation or 404 handling.
- Unauthenticated browser `GET` and `HEAD` requests to protected pages, and unauthenticated requests of any method to Administrator_Paths, are redirected to `/login` with no protected response body.
- Restricted sessions receive HTTP 403 for Administrator_Paths.
- Navigation is computed from the same permission map as the guards, not from separate template conditionals.

### Staff Account Service

`StaffAccountService` owns allowlisted account changes. Its commands contain only explicit fields:

```ts
type StaffRole = "Admin" | "Staff";
type AccountStatus = "active" | "deactivated";

interface CreateStaffAccountCommand {
  loginIdentifier: string;
  displayName: string;
  role: StaffRole;
  initialPassword: string;
}

interface UpdateStaffAccountCommand {
  displayName?: string;
  role?: StaffRole;
  status?: AccountStatus;
}
```

Login identifiers are trimmed, normalized with Unicode NFKC, and lowercased using locale-independent ASCII rules. They contain 3 through 254 characters from ASCII letters, digits, `.`, `_`, `-`, `@`, and `+`. The normalized value has a unique database index. The display value retains the trimmed original spelling for presentation.

Display names contain 1 through 120 non-control characters after trimming. The application stores no arbitrary profile fields in Phase 1.

All mutating staff operations use transactions:

- Account creation inserts the unique normalized identifier and hashed password, sets `must_change_password=true`, and writes the audit event.
- Duplicate identifiers are rejected from the unique constraint with HTTP 409.
- Role or status changes lock the target account and all active Admin rows needed to enforce the last-active-Administrator rule.
- Deactivating or demoting the last active Administrator returns HTTP 409 without changes.
- Deactivation and role changes revoke affected sessions before the transaction commits.
- Administrator password reset hashes the new password, sets `must_change_password=true`, revokes all target sessions, and records only changed field names in audit metadata.

Password hashes are computed before opening the short database transaction so Argon2id work does not hold row locks longer than necessary.

### Audit Component

`AuditService.record` accepts an allowlisted action and typed metadata, then strips disallowed keys. Covered actions include:

- Login success, login failure, rate-limited login, and logout.
- Password change success and failure.
- Staff-account creation, profile update, role change, activation, deactivation, and password reset.
- Session revocation and CSRF rejection.

Audit events are inserted in the same database transaction as the staff-account mutation when one exists. Authentication failures that have no account transaction are written immediately. If audit persistence itself fails, the security-sensitive mutation fails rather than silently losing its audit record.

The audit metadata builder never accepts raw request bodies. It records changed field names and previous/new role or status values only. Passwords, hashes, session tokens, CSRF tokens, cookie values, database credentials, SQL statements, and stack traces are not valid metadata fields.

### Presentation Component

Handlebars layouts and partials render every page. `{{value}}` escaped output is mandatory; triple-brace output and custom unescaped helpers are prohibited for request or database values. The common layout receives:

```ts
interface LayoutViewModel {
  productName: string;
  displayName: string;
  role: StaffRole;
  navigation: Array<{ label: string; href: string; active: boolean }>;
  mainContent: unknown;
  csrfToken?: string;
  feedback?: { kind: "success" | "error"; text: string };
}
```

Bootstrap 5 assets are served from the same origin and versioned with the application. The layout does not depend on a CDN. JavaScript enhances error-summary focus and confirmation prompts, but login, password changes, account administration, logout, and audit filtering work with ordinary HTML form submissions.

Post/redirect/get uses fixed, allowlisted notice codes in query strings. Values such as `staff-created` and `password-changed` map to fixed text on the server. Submitted names, passwords, tokens, and error objects never appear in redirect URLs.

### Simplicity and Plain-Language Contract

Every Phase 1 page serves one main staff task. The page has exactly one visually dominant Primary_Action; secondary actions use lower-emphasis styling and never compete with it. A screen without a data change uses one primary navigation action. Staff landing pages use `Change password` as the single primary action, while Admin landing pages use `Manage staff`; `Sign out` remains a secondary header action.

Visible copy uses the following approved staff-facing vocabulary. Action labels contain at most four words, and instructional sentences contain at most 20 words. Staff-facing text excludes implementation terms such as CSRF, HTTP, SQL, session hash, and database constraint.

| Task | Primary action | Navigation or page title | Plain-language guidance |
| --- | --- | --- | --- |
| Sign in | `Sign in` | `Staff sign in` | `Use your staff login and password.` |
| Change own password | `Save new password` | `Change password` | `Enter your current password, then choose a new one.` |
| Create staff account | `Add staff member` | `Add staff member` | `Enter the person's work details. New staff can sign in after you save.` |
| Edit staff account | `Save changes` | `Edit staff member` | `Change only the details that need updating.` |
| Deactivate staff account | `Deactivate account` | `Deactivate staff member?` | `This person will no longer be able to sign in.` |
| Reset staff password | `Reset password` | `Reset staff password?` | `The person must choose a new password at the next sign in.` |
| Filter audit events | `Show activity` | `Activity log` | `Choose any filters, then show the matching activity.` |

Navigation labels are `Home`, `Staff`, `Activity log`, `Change password`, and `Sign out`, filtered by server-side permission. The current page has a text or programmatic current-page indication. The mobile disclosure has a visible `Menu` label; essential actions remain visible on the page and do not depend on hover or icon recognition. Icons, when present, supplement text and are hidden from assistive technology when redundant.

Forms show only the fields needed for the current task. New staff accounts default to the `Staff` role and active status. Safe non-password values survive validation failures, and password fields are cleared. Every error names the field and gives a direct correction in plain language. Success and error feedback states the outcome and next step in text; color and icons are supplementary. Feedback never exposes a status code, SQL, stack, token, or security-internal term.

Deactivation, demotion, and Administrator password reset use a server-rendered confirmation step. The step names the affected staff member, describes the access consequence, and provides labeled cancel and confirm buttons. The initial request performs no mutation. Only a separate confirmed request with valid authorization and CSRF data can proceed; cancel returns to the staff page without changes.

Navigation links, form controls, and action controls have a minimum 44-by-44-CSS-pixel target at both required viewports. Spacing prevents adjacent target activation. Inline prose links are excluded from the target-size rule but remain keyboard accessible.

### Usability Verification Protocol

Simplicity is accepted through observed performance, not age. At least five anonymous Usability_Participants represent the intended range of staff computer experience, including limited computer experience, and receive no product-specific training. The moderator gives only the task goal, such as `Add a new staff member named Sam`, and does not demonstrate steps or explain terminology. Visible interface text and controls are the only guidance.

The protocol covers every Core_Phase_1_Workflow. It records anonymous participant ID, task completion without assistance, requests for help, errors, recovery, and observed comprehension. At least 80 percent of participants must complete each workflow without assistance, and no Critical_Usability_Error may occur. Completion time is diagnostic rather than a pass/fail threshold so keyboard and assistive-technology users are not penalized. Results contain no real passwords, session identifiers, CSRF tokens, or other secrets. Age is neither a selection shortcut nor evidence of usability.

## Data Models

All tables use InnoDB and `utf8mb4`. Timestamps are UTC `DATETIME(3)` values. Application-generated UUIDs use `CHAR(36)`. Foreign keys use restrictive deletion so audit and staff history is not silently removed.

### `staff_accounts`

| Column | Type and constraint | Purpose |
| --- | --- | --- |
| `id` | `CHAR(36)`, primary key | Internal account identifier |
| `login_identifier` | `VARCHAR(254)`, not null, unique | Canonical login identifier |
| `login_display` | `VARCHAR(254)`, not null | Trimmed display form |
| `display_name` | `VARCHAR(120)`, not null | Staff member's display name |
| `password_hash` | `VARCHAR(512)`, not null | Encoded Argon2id value only |
| `role` | `ENUM('Admin','Staff')`, not null | Current role |
| `is_active` | `BOOLEAN`, not null | Active or deactivated status |
| `must_change_password` | `BOOLEAN`, not null | Restricted-login state |
| `created_at`, `updated_at` | `DATETIME(3)`, not null | Account timestamps |
| `password_changed_at` | `DATETIME(3)`, null | Last successful password change |

Indexes support the unique normalized identifier and active-Admin checks. The database does not store plaintext passwords, password hints, or reset tokens.

### `session_records`

| Column | Type and constraint | Purpose |
| --- | --- |
| `id` | `CHAR(36)`, primary key | Internal session identifier |
| `session_token_hash` | `BINARY(32)`, not null, unique | HMAC-SHA256 of the opaque cookie token keyed by Session_Token_Lookup_Key |
| `public_token_id` | `CHAR(36)`, not null, unique | Non-secret CSRF-binding identifier |
| `csrf_secret` | `BINARY(32)`, not null | Server-side CSRF HMAC secret |
| `staff_account_id` | `CHAR(36)`, null, foreign key | Null only for anonymous login sessions |
| `mode` | `ENUM('anonymous','authenticated','restricted')`, not null | Session permission mode |
| `created_at` | `DATETIME(3)`, not null | Absolute-expiry anchor |
| `last_activity_at` | `DATETIME(3)`, not null | Idle-expiry anchor |
| `absolute_expires_at` | `DATETIME(3)`, not null | Absolute expiry |
| `revoked_at` | `DATETIME(3)`, null | Revocation state |
| `revocation_reason` | `VARCHAR(40)`, null | Allowlisted operational reason |

Indexes cover token hash, account and revocation state, absolute expiry, and revocation cleanup. Raw cookie tokens and CSRF form tokens are absent.

### `login_attempt_records`

| Column | Type and constraint | Purpose |
| --- | --- |
| `id` | `BIGINT UNSIGNED`, auto-increment primary key | Attempt identifier |
| `normalized_login` | `VARCHAR(254)`, not null | Canonical attempted identifier |
| `source_ip` | `VARCHAR(45)`, not null | Canonical IPv4 or IPv6 peer address |
| `attempted_at` | `DATETIME(3)`, not null | Failure timestamp |

Indexes cover `(normalized_login, source_ip, attempted_at)` and `(source_ip, attempted_at)`. Records older than the configured window are pruned during login processing.

### `login_rate_limit_buckets`

| Column | Type and constraint | Purpose |
| --- | --- |
| `id` | `BIGINT UNSIGNED`, auto-increment primary key | Bucket identifier |
| `scope` | `ENUM('account_ip','ip')`, not null | Throttle dimension |
| `scope_key_hash` | `BINARY(32)`, not null | SHA-256 of canonical scope values |
| `blocked_until` | `DATETIME(3)`, null | Current block expiry |
| `updated_at` | `DATETIME(3)`, not null | Maintenance timestamp |

A unique index covers `(scope, scope_key_hash)`. The bucket row also provides a stable lock target when no recent attempt exists.

### `audit_events`

| Column | Type and constraint | Purpose |
| --- | --- |
| `id` | `BIGINT UNSIGNED`, auto-increment primary key | Event identifier |
| `occurred_at` | `DATETIME(3)`, not null | Event time |
| `actor_staff_account_id` | `CHAR(36)`, null, foreign key | Authenticated actor when available |
| `actor_login_identifier` | `VARCHAR(254)`, null | Actor or attempted login identifier |
| `source_ip` | `VARCHAR(45)`, not null | Canonical source address |
| `action` | `VARCHAR(80)`, not null | Allowlisted action name |
| `outcome` | `ENUM('success','failure')`, not null | Action result |
| `metadata` | `JSON`, not null | Allowlisted non-secret fields only |

Indexes cover `occurred_at`, actor, action, outcome, and combinations used by the Admin filters. The table has no password, session-token, CSRF-token, cookie, or credential column.

### `application_bootstrap_state`

| Column | Type and constraint | Purpose |
| --- | --- |
| `id` | `TINYINT`, primary key, fixed value 1 | Singleton lock row |
| `initial_admin_completed_at` | `DATETIME(3)`, null | Completion marker |

The initial migration seeds the singleton row. The bootstrap command locks this row, checks for any existing staff account, creates the initial Admin if the store is empty, and marks completion in one transaction. This prevents two concurrent bootstrap commands from creating two initial Administrators.

### Entity Relationships and Invariants

- One `staff_accounts` row can have many `session_records` and `audit_events` rows.
- Anonymous session rows have no staff account and can access only login behavior.
- Authenticated and restricted session rows must reference an active staff account.
- Revoking a session changes state; it does not expose or delete audit evidence.
- Login attempts and rate-limit buckets are operational security records, not staff accounts.
- Every staff-account role or status mutation has a corresponding audit event in the same transaction.

### Initial Migration

`Phase1Foundation<timestamp>` performs only the following operations:

1. Create `staff_accounts`, `session_records`, `login_attempt_records`, `login_rate_limit_buckets`, `audit_events`, and `application_bootstrap_state`.
2. Add the indexes, foreign keys, enum domains, and unique constraints described above.
3. Seed only the singleton bootstrap-state row.

The migration creates no later-phase table and does not alter an existing application table. On a populated database, all pre-existing rows remain unchanged. TypeORM's own migrations table records the successful migration.

## Security Design

### Login and Session Flow

1. `GET /login` creates an anonymous MySQL session if no usable anonymous session exists and sets the session cookie.
2. The login page renders a CSRF token bound to that anonymous session.
3. `POST /login` validates CSRF, normalizes the identifier, and checks rate-limit state before password verification.
4. Invalid credentials and deactivated accounts return the same HTTP 401 page with `Invalid login credentials`. No session is created.
5. A successful login clears pair failures, revokes the anonymous session, and inserts a new staff session with a new opaque token and CSRF secret.
6. Accounts requiring a password change receive a restricted session and a redirect to `/account/password`. Other accounts receive a full session and a redirect to `/`.
7. Protected requests resolve the token hash to a session and account on every request. Browser-provided role or account fields are ignored.

### Cookie Policy

| Attribute | Value |
| --- | --- |
| Name | `rbs_session` |
| Value | Only the opaque 32-byte session token |
| `HttpOnly` | Always |
| `Secure` | When `NODE_ENV=production`; configuration validation requires `COOKIE_SECURE=true` |
| `Path` | `/` |
| `SameSite` | `Lax` |
| `Domain` | Omitted |
| Expiry | Session cookie; server-side idle and absolute limits remain authoritative |

Invalid-session responses expire the cookie with the same name, path, and security attributes. Session identifiers are never accepted from URLs or form fields.

### Password-Change Flow

- The caller must supply the correct current password and a valid new password.
- A wrong current password returns HTTP 400 and leaves the hash and sessions unchanged.
- A successful change clears `must_change_password`, updates `password_changed_at`, revokes every other session, and records an audit event.
- A restricted session is revoked and replaced with a full session after the password change so it cannot retain restricted permissions.
- Administrator password resets always set `must_change_password=true` and revoke all sessions for the target account.

### Session Revocation Triggers

| Trigger | Required effect |
| --- | --- |
| Successful authentication | Revoke the anonymous/pre-authentication session |
| Logout | Revoke the current session |
| Role change | Revoke all target-account sessions |
| Account deactivation | Revoke all target-account sessions and reject future login |
| Administrator password reset | Revoke all target-account sessions |
| Own password change | Revoke all other sessions; rotate a restricted current session |
| Idle or absolute expiry | Deny access, clear cookie, require login |
| `SESSION_SECRET` rotation | Existing keyed lookup hashes become unresolvable; deny access, clear cookie, require login |

### Input, Browser, and Query Controls

- DTOs allowlist types, required fields, lengths, roles, statuses, UUID route parameters, filter values, and action intents.
- Unknown body properties are rejected rather than silently copied into entities.
- TypeORM repositories and QueryBuilder bind values. Request values are never concatenated into SQL.
- HTML responses include `Content-Security-Policy: default-src 'self'; frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer`.
- Handlebars escapes staff names, login identifiers, audit values, and all other user-entered text.
- The generic production 500 page contains no stack trace, SQL, environment value, or secret material.
- Application logs use a redaction allowlist. Request bodies, cookies, authorization headers, session tokens, CSRF tokens, password fields, and database credentials are never logged.

## Error Handling

### Startup and CLI Errors

| Failure | Behavior |
| --- | --- |
| Missing or invalid environment value | Stop before listening; name the setting and validation rule; omit the value |
| Production session secret below 32 bytes | Stop with a session-secret length error |
| Database unavailable | Stop with a generic database connection failure and no password |
| Migration failure | Stop the run; report migration name and database error; do not record success |
| Bootstrap with existing account | Make no changes and report that bootstrap is unavailable |
| Bootstrap with invalid environment credentials | Make no account changes and identify only the invalid field names |

### HTTP Errors

| Condition | Status and behavior |
| --- | --- |
| DTO validation failure | HTTP 400, field-level errors, submitted non-password values preserved, no mutation |
| Unconfirmed deactivation, demotion, or Administrator password reset | Render the named confirmation step with access consequence and labeled cancel/confirm actions; no state change |
| Cancelled disruptive-action confirmation | Return to the staff page without changes |
| Invalid login or deactivated account | HTTP 401, fixed `Invalid login credentials` message, no session |
| Missing/invalid CSRF token | HTTP 403 generic page, no controller or mutation |
| Unauthenticated protected page or Administrator_Path | Redirect to `/login`, no protected body |
| Staff requests any Administrator_Path with any method | HTTP 403 before CSRF, controller, or 404 handling; no business mutation |
| Restricted session requests an Administrator_Path | HTTP 403, no protected body or controller invocation |
| Registered protected route lacks permission metadata | HTTP 403 |
| Duplicate normalized login identifier | HTTP 409, existing account unchanged |
| Deactivate/demote last active Administrator | HTTP 409, role and status unchanged |
| Rate-limited login | HTTP 429, `Retry-After`, no password verification |
| Admin requests an unmatched method/path combination | Normal generic HTTP 404 after method-agnostic authorization; no route-specific CSRF interception |
| Unknown non-Administrator route or later-phase business URL | HTTP 404 generic Phase 1 page |
| Unexpected error | HTTP 500 generic page; server log contains only redacted correlation data |

Exception filters distinguish browser form posts from command execution but return HTML for browser routes. Validation and conflict responses preserve safe form state without echoing password, token, cookie, or secret values.

### Transaction and Concurrency Rules

- Unique staff login identifiers are enforced both by service checks and a MySQL unique index. The database constraint is authoritative under races.
- Last-active-Administrator changes lock the relevant Admin rows before counting and updating.
- Session rotation revokes the old session and inserts the replacement in one transaction.
- Login-rate-limit bucket rows are locked in a stable scope order, avoiding concurrent threshold overshoot and deadlocks between pair and IP updates.
- Audit writes for staff mutations share the mutation transaction.
- No `synchronize`, automatic HTTP migration, destructive reset, or later-phase transaction is used.

## Accessibility and Responsive UI

The UI targets WCAG 2.1 AA behavior using semantic HTML and Bootstrap 5 without claiming an unsupported certification.

### Layout and Navigation

- A skip link precedes the navigation and targets the main content.
- The header includes the product name, current display name, current role, and a logout form.
- Navigation contains only server-authorized destinations.
- The main region, error summary, and feedback regions have stable landmarks and headings.
- Staff-only pages are absent from Staff navigation and still return HTTP 403 on direct requests.

### Forms and Feedback

- Every input has a programmatic `<label>` and an `autocomplete` value appropriate for username, current password, or new password.
- Required fields and format expectations are described in text before submission.
- Field errors are adjacent to inputs and linked with `aria-describedby`; an error summary uses `role="alert"` and receives focus after a failed submission.
- Success and error states include text and an icon or heading, never color alone.
- Focus order follows the DOM. JavaScript does not create positive `tabindex` values or remove focus outlines.
- Destructive account actions use a named submit button and an optional confirmation enhancement; the server remains authoritative without JavaScript.

### Viewport Behavior

- At 320 CSS pixels, navigation collapses into an accessible Bootstrap disclosure, form columns become one column, tables switch to labeled record blocks, and actions wrap without page-level horizontal scrolling.
- At 1280 CSS pixels, main content uses a bounded measure and forms use a readable maximum width while navigation and primary actions remain visible.
- Validation messages, display names, and audit values wrap with `overflow-wrap: anywhere` without overlapping adjacent controls.
- Browser tests assert no document-level horizontal overflow, visible focus, reachable controls, and labels at both widths.

## Testing Strategy

### Test Layers

| Layer | Coverage |
| --- | --- |
| Unit tests | Environment parsing, password policy and Argon2id parameters, session expiry decisions, CSRF binding, rate-limit timelines, role matrix, DTO allowlists, audit redaction, plain-language copy limits, and view helpers |
| MySQL integration tests | Migrations, unique constraints, last-Admin locking, session persistence/revocation, throttling under concurrent requests, audit transactions, parameterized queries, and bootstrap concurrency |
| HTTP integration tests | Login, logout, password change, cookies, CSRF failures, validation, 401/403/404/409/429 responses, security headers, safe 500 handling, method-agnostic Administrator_Path authorization before the final 404 boundary, primary-action structure, safe form preservation, feedback, and destructive-action confirmation |
| Browser tests | Both roles, direct Admin URL/form denial, supported and unsupported HTTP methods through browser/request contexts, unauthenticated content denial, restricted-session containment, all account-management forms, audit filters, keyboard/focus behavior, escaping, 320/1280 layouts, 44-by-44-CSS-pixel targets, current-page navigation, icon independence, and first-use task flows |
| Usability tests | At least five untrained Usability_Participants, every Core_Phase_1_Workflow, at least 80 percent unassisted completion per workflow, zero Critical_Usability_Errors, and no age-based inference |
| Delivery smoke tests | Build output, direct Node startup, migration status, `.env.example` completeness, fixed stack, excluded dependencies, absence of later-phase artifacts, and usability-report presence |

Integration tests use a disposable MySQL schema, never a developer or production schema. Database setup applies migrations with `synchronize: false`. Browser tests start the compiled application with test-only environment values and stop it after the single-run suite.

The final verification harness is a standalone Node script, not a Jest or Playwright test file. It runs through `npm run verify:phase1`, invokes the documented build, `npm test -- --runInBand`, `npm run test:browser`, migration-status, and migration-run commands once, and cannot recursively invoke itself through test discovery.

Two migration fixtures are required:

- An empty schema, proving the complete Phase 1 schema is created and the migration is recorded.
- A schema with an unrelated pre-existing table and representative rows, proving the additive migration preserves every original row and value.

### Property-Based Testing

`fast-check` implements the properties below. Each test runs at least 100 generated cases and uses a fake clock where time is relevant. Pure services use in-memory repository fakes. Properties that depend on MySQL constraints, transactions, cookie headers, or real rendering have focused integration counterparts; infrastructure setup is not itself turned into a high-volume property test.

Every property test title includes:

```text
Feature: room-booking-guest-management, Property N: <property title>
```

Generators include empty strings, whitespace, Unicode, HTML metacharacters, SQL metacharacters, malformed UUIDs, long values, boundary password lengths, expired timestamps, both roles, active/deactivated accounts, and arbitrary session collections. Generated secrets are synthetic test values.

### Requirement Verification Matrix

| Verification area | Representative checks |
| --- | --- |
| Repository and delivery | Inspection report, preservation fixtures, fixed dependency scan, build and direct-Node startup |
| Configuration | Every required variable, invalid positive integers, production secret bytes, secret-free errors, and Session_Token_Lookup_Key derivation |
| Database | InnoDB/utf8mb4 metadata, `synchronize:false`, migration order/failure, empty and populated schemas |
| Accounts and passwords | Bootstrap empty/non-empty/concurrent cases, unique identifiers, last Admin, deactivation, Argon2id settings, password boundaries |
| Sessions and cookies | Entropy shape, keyed lookup hashes without raw tokens, cookie attributes, idle/absolute expiry, rotation, logout, revocation, deactivated accounts, and secret-rotation invalidation |
| Throttling | Pair threshold, IP threshold, overrides, persistence, Retry-After, no verifier call while blocked, pruning |
| CSRF | Every state-changing route, missing/foreign/malformed tokens, login token, authentication rotation, independent of SameSite, and no CSRF interception of unmatched method/path combinations |
| Authorization | Every route and method plus unregistered Administrator_Path/method combinations for public, Staff, Admin, restricted, and unauthenticated requests; Staff and restricted 403 responses, safe login redirects, and Admin access to normal 404 handling |
| UI and accessibility | Required pages and operations, escaped output, labels, text feedback, focus, 320/1280 layouts, safe errors, one Primary_Action, plain-language copy, obvious current-page navigation, 44-by-44-CSS-pixel targets, minimal/defaulted fields, forgiving forms, text feedback, destructive-action confirmation, no icon-only or hidden essential actions, and unassisted Core_Phase_1_Workflow completion |
| Audit | Every covered action, changed-field metadata, secret exclusion, persistence, Admin-only filters |
| Phase 1 boundary | Later-phase tables/modules/navigation absent; representative non-Administrator later-phase URLs return HTTP 404; unlisted Administrator_Paths authorize before any 404 |

## Correctness Properties

A property is a behavior that must hold across all valid inputs and states. Properties supplement specific examples and infrastructure checks; they do not replace browser, migration, or delivery tests.

### Redundancy and Consolidation Review

The initial criteria analysis was consolidated before writing these properties:

- Configuration startup validation, safe diagnostics, secret length, and positive-integer parsing form one configuration property.
- Account creation and the required password-change flag form one account-creation property. Duplicate identity handling remains separate because it verifies HTTP 409 and state preservation.
- Deactivation, deactivated-account denial, and role-change revocation form one access-revocation property. Password-change session behavior remains separate because the current session is treated differently from other sessions.
- Argon2id parameters, unique salts, and encoded-only persistence form one password-storage property.
- Cookie-token opacity and server-side token storage form one session-token property. Fixed cookie attributes are verified with focused HTTP examples rather than redundant generated cases.
- Pair and IP throttling remain separate because they aggregate different dimensions. Environment overrides are included in both properties rather than repeated as separate properties.
- CSRF rejection and CSRF rotation remain separate: one proves no state change on failure, and the other proves token replacement after authentication.
- Role permissions, unauthenticated denial, default denial, method-independent Administrator_Path enforcement, and Admin fall-through to normal 404 handling form one authorization-matrix property. Navigation filtering remains separate because it concerns rendered links rather than request access.
- Input allowlisting and no-mutation-on-validation-failure form one property. Parameter binding remains separate because it verifies the persistence boundary.
- Audit event completeness and staff-account before/after metadata form separate properties. Secret exclusion is consolidated into one cross-surface property covering passwords, sessions, and credentials.
- Build, migrations, responsive layout, accessibility walkthroughs, later-route 404 checks, and one-time configuration are covered by smoke, integration, or example tests instead of property tests.
- Touch-target measurement, mobile menu behavior, and observed participant performance are browser or usability checks, not high-volume property tests.
- Primary-action structure, plain-language copy, forgiving-form state, and destructive-action confirmation form four non-overlapping properties. Existing validation, escaping, secret-exclusion, and authorization properties continue to cover their respective behavior.

No remaining property is intentionally implied by another property.

### Property 1: Configuration acceptance and safe diagnostics

*For any* environment map, startup accepts the map only when every required value satisfies its allowlisted type and range, rejects invalid positive-integer and production-secret-length cases before listening, names the invalid setting, and excludes the supplied value from diagnostics.

**Validates: Requirements 3.1, 3.2, 3.5, 3.7**

### Property 2: Bootstrap preserves a non-empty account store

*For any* non-empty staff-account store, running the initial Administrator bootstrap any number of times leaves the account store unchanged and reports that bootstrap is unavailable.

**Validates: Requirements 5.4**

### Property 3: Valid account creation produces canonical, restricted-password state

*For any* valid staff-account creation input, the created account has the canonical unique login identifier, trimmed display values, requested role and active status, a hashed initial password, and `must_change_password=true`.

**Validates: Requirements 5.5, 5.8**

### Property 4: Duplicate normalized identifiers are atomic conflicts

*For any* existing staff account and submitted identifier whose canonical form matches it, the request returns HTTP 409 and leaves the existing account and all other persistent state unchanged.

**Validates: Requirements 5.6**

### Property 5: The last active Administrator is preserved

*For any* staff-account collection with exactly one active Administrator, an attempt to deactivate or demote that Administrator returns HTTP 409 and preserves its role and active status.

**Validates: Requirements 5.9**

### Property 6: Deactivation and role changes revoke access

*For any* staff account and collection of sessions, deactivating the account or changing its role revokes every affected existing session, and a deactivated account cannot authenticate or use an old Session_Cookie.

**Validates: Requirements 5.10, 5.11, 7.8, 10.7**

### Property 7: Passwords are stored only as independently salted Argon2id hashes

*For any* valid password, each password-hashing operation produces an encoded Argon2id value using at least 19,456 KiB memory, two iterations, parallelism one, and an independent random salt; persisted account data contains no plaintext password.

**Validates: Requirements 6.1, 6.2**

### Property 8: Password length boundaries are enforced

*For any* string, a new or changed password is accepted by the length rule if and only if its Unicode code-point length is between 12 and 128 inclusive; values outside that range produce a field-level error.

**Validates: Requirements 6.3**

### Property 9: Failed authentication is generic and creates no session

*For any* invalid credential submission or submission for a deactivated account, the response is HTTP 401 with `Invalid login credentials`, no Session_Record is created, and the response reveals no account-status details.

**Validates: Requirements 6.6**

### Property 10: Successful password change revokes other sessions

*For any* account, valid current password, valid new password, and collection of sessions, a successful password change stores the new hash, clears the password-change requirement, revokes every session except the permitted current session, and replaces a restricted current session with a full session.

**Validates: Requirements 6.7, 7.8**

### Property 11: Failed password change preserves credentials and sessions

*For any* incorrect current-password submission, the response is HTTP 400 and the existing password hash and complete session collection remain unchanged.

**Validates: Requirements 6.8**

### Property 12: Session cookies contain only opaque server-backed tokens

*For any* created session and associated account, the cookie contains only a unique opaque token with at least 128 bits of cryptographic randomness, while MySQL stores only the keyed lookup hash derived with Session_Token_Lookup_Key and all account attributes, roles, password data, and CSRF tokens remain outside the cookie value.

**Validates: Requirements 3.8, 7.1, 7.2**

### Property 13: Session validity obeys idle and absolute bounds

*For any* creation time, last-activity time, current time, and positive timeout overrides, an unrevoked session is valid only before both the idle deadline and the absolute deadline, using 30 minutes and 12 hours as the respective defaults.

**Validates: Requirements 7.5**

### Property 14: Invalid sessions cannot reach protected content

*For any* expired, revoked, malformed, or unknown session token and any protected route, the request is denied, the Session_Cookie is cleared, the browser is redirected to login, and no protected content is returned.

**Validates: Requirements 7.6**

### Property 15: Authentication rotates the pre-authentication session

*For any* usable anonymous session, successful authentication revokes that session and issues a distinct staff-session token, so the old token cannot authenticate a later request.

**Validates: Requirements 7.7**

### Property 16: Logout revokes the current session

*For any* authenticated or restricted session and valid CSRF token, logout revokes the current Session_Record, clears the Session_Cookie, and redirects to login.

**Validates: Requirements 7.9**

### Property 17: Account-and-IP throttling enforces the configured threshold

*For any* positive threshold and window overrides and any failure timeline for one normalized login identifier and source IP, once the configured number of failures occurs within the window, further attempts are rejected with HTTP 429 and a positive `Retry-After` value until the 15-minute-or-configured block expires.

**Validates: Requirements 8.2, 8.4**

### Property 18: Source-IP throttling aggregates across login identifiers

*For any* positive threshold and window overrides and any distribution of failures across login identifiers from one source IP, reaching the configured IP threshold blocks further attempts from that IP with HTTP 429 and `Retry-After` until the block expires.

**Validates: Requirements 8.3, 8.4**

### Property 19: Successful login clears pair failures

*For any* failure history below an active block for one normalized login identifier and source IP, successful authentication removes that pair's failed-attempt records and pair block.

**Validates: Requirements 8.5**

### Property 20: Throttled login short-circuits verification and account disclosure

*For any* rate-limited request and any account-existence or account-status state, the password verifier is not invoked and the response exposes no account information.

**Validates: Requirements 8.6**

### Property 21: Login processing prunes only expired attempt records

*For any* collection of attempt timestamps and a configured window, login processing removes records older than the window cutoff and retains records inside the window.

**Validates: Requirements 8.7**

### Property 22: Invalid CSRF tokens prevent every state change

*For any* state-changing Phase 1 route and any missing, expired, malformed, foreign-session, or mismatched CSRF token, the request returns HTTP 403 before invoking the handler and leaves all persistent state unchanged.

**Validates: Requirements 9.1, 9.2**

### Property 23: Authentication replaces the CSRF token

*For any* anonymous session and successful authentication, the new staff session has a different CSRF token, and the anonymous session's token cannot authorize a state-changing request in the new session.

**Validates: Requirements 9.3**

### Property 24: CSRF forms use escaped hidden values without URL exposure

*For any* session-bound CSRF token, every rendered state-changing form contains the token only as an escaped hidden `_csrf` value, and the token is absent from URLs, logs, and Audit_Event metadata.

**Validates: Requirements 9.4**

### Property 25: Server authorization matches the explicit permission matrix

*For any* request path, HTTP method, role, and session state, access is granted only by explicit permission: Admin receives common and Admin operations, Staff receives common and own-password operations, Staff receives HTTP 403 for every Administrator_Path even when that method/path has no registered route, restricted sessions receive HTTP 403 for Administrator_Paths, unauthenticated protected requests receive no protected content, and registered protected routes without permission metadata receive HTTP 403. An authenticated Admin requesting an unmatched Administrator_Path/method combination outside route-specific CSRF handling reaches the normal 404 handler. Denied requests execute no handler or business mutation.

**Validates: Requirements 10.1, 10.2, 10.3, 10.4, 10.5, 10.8, 13.9**

### Property 26: Navigation exactly reflects server permissions

*For any* authenticated role and page, rendered navigation contains the destinations permitted to that role and no unauthorized operation links.

**Validates: Requirements 10.6**

### Property 27: Authenticated layouts contain the required common elements

*For any* authenticated staff account and role, the rendered layout contains the product name, current display name, current role, role-permitted navigation, main content region, and logout form.

**Validates: Requirements 11.4**

### Property 28: User-entered text is escaped in rendered HTML

*For any* user-entered text containing HTML or script metacharacters, every rendered Phase 1 template emits escaped text and no executable markup.

**Validates: Requirements 11.9**

### Property 29: Production errors expose no internal details

*For any* unexpected internal error containing stack, SQL, environment, or secret-like values, the production response is a generic HTTP 500 page and exposes none of those values.

**Validates: Requirements 11.10**

### Property 30: Invalid allowlisted input is rejected without mutation

*For any* form payload and initial persistent state, input is accepted only when it satisfies the server-side allowlist; invalid types, missing fields, lengths, roles, statuses, identifiers, and unknown fields produce HTTP 400 with field errors and no state change.

**Validates: Requirements 12.1, 12.2**

### Property 31: Request values remain data in database queries

*For any* request string containing SQL metacharacters, repository execution uses bound parameters and treats the value as literal data rather than SQL syntax.

**Validates: Requirements 12.3**

### Property 32: Covered security actions create complete audit events

*For any* covered login, logout, password, staff-account, role, or session-revocation action and outcome, an Audit_Event contains timestamp, allowlisted action, outcome, source IP, and actor or attempted login identifier.

**Validates: Requirements 12.5**

### Property 33: Staff-account audit metadata describes only safe changes

*For any* staff-account mutation, audit metadata contains the changed field names and previous/new role or account-status values when applicable, while excluding password values and all other non-allowlisted fields.

**Validates: Requirements 12.7**

### Property 34: Audit filters return exactly the matching events

*For any* collection of audit events and valid date-range, actor, action, and outcome filters, the Administrator audit query returns exactly the events satisfying all supplied filters.

**Validates: Requirements 12.8**

### Property 35: Secrets are excluded from observable artifacts

*For any* generated password, password hash, session identifier, CSRF token, cookie value, or database credential, passwords and hashes are absent from HTML, logs, audit records, and errors; session identifiers are absent from URLs, HTML, logs, and audit records; CSRF tokens are absent from URLs, logs, and audit records; and cookie values and database credentials are absent from logs and audit records.

**Validates: Requirements 6.9, 7.10, 12.6**

### Property 36: Each Phase 1 screen has one obvious next step

*For any* Phase 1 page, authenticated role, and workflow state, the rendered page contains exactly one visually dominant Primary_Action, visually secondary alternatives, a current-page navigation indication, and visible text-labeled access to every action required on that page without hover, icon recognition, or an undocumented URL.

**Validates: Requirements 11.11, 11.13, 11.19**

### Property 37: Staff-facing copy is short and non-technical

*For any* Phase 1 page and success or validation outcome, visible action labels contain at most four words, instructional sentences contain at most 20 words, approved Plain_Language vocabulary is used, excluded implementation terms are absent, and the outcome and next step are available as text.

**Validates: Requirements 11.12, 11.18**

### Property 38: Forms minimize work and preserve safe entries

*For any* valid or invalid Phase 1 form submission, only fields required for the current task are requested, a new Staff_Account defaults to the `Staff` role and active status, every safe non-password value is preserved after an error, and each invalid field receives a Plain_Language correction without re-entry of unaffected fields.

**Validates: Requirements 11.15, 11.16**

### Property 39: Disruptive staff actions require informed confirmation

*For any* Staff_Account and requested deactivation, demotion, or Administrator password reset, an unconfirmed request leaves all persistent state unchanged, while the confirmation view names the affected Staff_Member, states the access consequence, and offers labeled cancel and confirm actions; cancel also leaves all persistent state unchanged.

**Validates: Requirements 11.17**

## Phase 1 Delivery Boundaries

### Explicitly Excluded

The Phase 1 schema and application contain none of the following:

- Room, Guest, Booking, Food_Requirement, Invoice, Payment, dashboard, or report entities.
- Booking availability transactions, stay-state transitions, food pages, invoice calculations, PDF generation, CSV export, and operational reporting.
- Later-phase navigation, placeholder routes, fake controllers, disabled menu entries, or reserved service implementations.
- Production deployment execution, final Phase 6 hardening, dependency-release approval, and production backup orchestration.
- Redis, mandatory Docker, separate frontend/backend processes, SPA frameworks, WebSockets, background workers, and paid APIs.

A request to an unimplemented business URL outside an Administrator_Path reaches the generic 404 handler. The response contains no later-phase navigation or business content. An unimplemented Administrator_Path first follows Requirement 10 method-agnostic authorization, so only an authenticated Admin can continue to the generic 404 handler.

### Phase 1 Completion Checks

Phase 1 is complete only when:

1. The inspection report exists and all preservation conflicts have been resolved without data loss.
2. The build, complete unit/integration/property/browser/delivery test suite, and migration commands complete successfully against the test environment. Test tasks marked optional in `tasks.md` are optional only for implementation scheduling; Phase 1 sign-off requires every documented automated test to exist and pass.
3. Both empty-database and populated-database migration fixtures pass.
4. Requirements 1 through 12 are represented by the modules, controls, and verification checks above.
5. Security tests demonstrate safe configuration, passwords, sessions, cookies, CSRF handling, throttling, authorization, audit records, input validation, output escaping, headers, and error pages.
6. Staff and unauthenticated browser tests prove method-independent HTTP 403 for Administrator_Paths and protected-content denial respectively, including method mismatches and unregistered paths with no account, role, business-state, or Audit_Event mutation, and authenticated Admin unsupported methods can reach the generic 404 handler.
7. The compiled application runs directly with Node.js and MySQL, with `synchronize:false` and no automatic migration.
8. The schema, dependency inventory, route inventory, and navigation contain no later-phase business module.
9. Browser checks pass for Primary_Action count, Plain_Language copy, current-page navigation, 44-by-44-CSS-pixel targets, minimal/defaulted fields, forgiving forms, text feedback, explicit destructive-action confirmation, and icon independence.
10. The usability report contains at least five untrained Usability_Participants, at least 80 percent unassisted completion for every Core_Phase_1_Workflow, no Critical_Usability_Error, and conclusions based on observed performance rather than age.