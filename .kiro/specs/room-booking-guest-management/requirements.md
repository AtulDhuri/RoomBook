# Requirements Document

## Introduction

This document defines the complete planned Room Booking and Guest Management System and separates the planned capabilities into six delivery phases. Phase 1 is the only implementation scope authorized by this document. Phase 1 covers repository inspection, one NestJS TypeScript application, MySQL/InnoDB persistence through TypeORM migrations, environment-based configuration, secure staff authentication, Administrator and Staff roles, MySQL-backed server-side sessions, password hashing, CSRF protection, role-based authorization, login rate limiting, secure cookies, and a responsive Handlebars/Bootstrap 5 application layout.

Phase 1 screens shall be self-explanatory for hotel staff with limited computer experience. Simplicity is a measurable task-completion and interface requirement, not a claim that age alone determines usability.

Requirements 14 through 21 describe later phases for rooms and guests, transactional bookings and stays, guest food requirements, accommodation-only billing and payments, PDF invoices, CSV exports, dashboards, reports, and production preparation. The Phase 1 delivery excludes those later-phase capabilities.

All staff and administrator application operations shall be available through the browser UI. CLI commands are limited to development setup, inspection, builds, tests, database migrations, and the one-time initial Administrator bootstrap. The system shall use one server-rendered NestJS application with MySQL/InnoDB, TypeORM, Handlebars, Bootstrap 5, vanilla JavaScript, PDFKit for later invoices, and CSV for later exports. The system shall exclude separate frontend and backend applications, React, Angular, Next.js, Vite, microservices, Redis, mandatory Docker, WebSockets, background workers, and paid APIs.

## Glossary

- **Room_Booking_System**: The single NestJS TypeScript application, including its server-rendered browser UI, MySQL persistence, authentication, authorization, and phase-specific business capabilities.
- **Phase_1_Delivery**: The implementation package that satisfies Requirements 1 through 13 without implementing later-phase business capabilities.
- **Phase_1**: The foundation and secure-access phase covering Requirements 1 through 13.
- **Phase_2**: The rooms and guests phase covering Requirement 14.
- **Phase_3**: The transactional bookings, check-in, and checkout phase covering Requirements 15 and 16.
- **Phase_4**: The guest food requirements phase covering Requirement 17.
- **Phase_5**: The accommodation billing, payments, PDF invoice, and billing CSV export phase covering Requirements 18 and 19.
- **Phase_6**: The dashboard, reports, export, security, and deployment preparation phase covering Requirements 20 and 21.
- **Administrator**: A Staff_Member whose current role is `Admin` and who may perform Phase 1 staff-account administration and all operations available to the Staff role.
- **Staff_Member**: A person with an individual Staff_Account who can authenticate to the Room_Booking_System.
- **Staff_Account**: The persistent identity record containing a unique normalized login identifier, display name, password hash, role, active status, and password-change state.
- **Authenticated_Staff**: A Staff_Member with an active Staff_Account and a valid server-side Session_Record.
- **Session_Record**: The MySQL-backed server-side record containing a keyed lookup hash of an opaque session identifier, Staff_Account reference, creation time, last-activity time, absolute expiry time, and revocation state.
- **Session_Cookie**: The browser cookie containing only the opaque session identifier and cookie security attributes.
- **Session_Token_Lookup_Key**: The 32-byte key derived from the validated `SESSION_SECRET` with HKDF-SHA256 and used only to compute keyed session-token lookup hashes.
- **CSRF_Token**: A cryptographically random, session-associated value required to authorize a state-changing HTTP request.
- **Administrator_Path**: A request path that, in raw or safely decoded form after router-compatible normalization, equals `/admin` or begins with `/admin/`, regardless of whether a route is registered for the requested HTTP method.
- **Login_Attempt_Record**: The MySQL-backed record of failed login timestamps keyed by normalized login identifier and source IP address for rate limiting.
- **Database_Migration**: A versioned TypeORM schema change executed through a documented CLI command and recorded in the TypeORM migrations table.
- **Application_Layout**: The shared Handlebars page structure containing navigation, main content, form feedback, and role-appropriate actions.
- **Primary_Action**: The single visually dominant action that completes the main task of a Phase 1 page.
- **Core_Phase_1_Workflow**: Sign in, change own password, sign out, create a Staff_Account, edit a Staff_Account, deactivate a Staff_Account with confirmation, reset a staff password, or filter Audit_Events.
- **Plain_Language**: Short, familiar staff-facing wording that avoids implementation terminology and states the required action or correction directly.
- **Usability_Participant**: A person representative of the intended staff computer-experience range who has received no product-specific training; age alone is not a selection or acceptance criterion.
- **Critical_Usability_Error**: An observed action that changes the wrong record, exposes protected information, or leaves the participant unable to recover without assistance.
- **Audit_Event**: The persistent record of a security-relevant action, including timestamp, actor or attempted login identifier, source IP address, action, outcome, and non-secret metadata.
- **Room**: A bookable accommodation unit with a unique room number, room type, capacity, accommodation rate, and operational status.
- **Guest**: A person whose contact and stay-related details are recorded for a booking.
- **Stay_Interval**: The half-open date interval `[arrival_date, departure_date)`, where the arrival date is included and the departure date is excluded.
- **Booking**: The persistent reservation linking a Guest, a Room, a Stay_Interval, occupancy details, and a booking status.
- **Food_Requirement**: A Guest's dietary preference, allergy, intolerance, religious meal requirement, or related meal note for a specified stay period.
- **Invoice**: The accommodation-only financial document containing room charges, applicable taxes or discounts, payments, and an outstanding balance.
- **Payment**: A recorded receipt of money against an Invoice, without storage of full payment-card data.
- **CSV**: Comma-separated values formatted as UTF-8 text with a header row and spreadsheet-formula protection.
- **NestJS**: The TypeScript server application framework used for controllers, services, guards, validation, and server-rendered responses.
- **TypeORM**: The data-access library used for MySQL entities, repositories, transactions, and Database_Migrations.
- **Handlebars**: The server-side template engine used to render escaped HTML.
- **Bootstrap_5**: The CSS and layout framework used with vanilla JavaScript for responsive browser pages.
- **PDFKit**: The server-side PDF generation library reserved for Phase 5 invoices.
- **InnoDB**: The MySQL storage engine required for transactional tables and foreign-key enforcement.

## Requirements

### Requirement 1: Repository Inspection and Data Preservation

**User Story:** As a developer, I want Phase 1 to inspect and preserve existing work, so that setup does not overwrite source code or destroy database content.

#### Acceptance Criteria

1. WHEN Phase_1 implementation starts, THE Phase_1_Delivery SHALL inspect the workspace for package manifests, source directories, environment templates, existing migrations, and database configuration before generating application files.
2. THE Phase_1_Delivery SHALL record the inspection findings and selected integration actions in `docs/phase-1-repository-inspection.md`.
3. WHEN existing source files are present, THE Phase_1_Delivery SHALL preserve existing source content and apply only changes required for Phase_1 compatibility.
4. WHEN populated database tables are present, THE Phase_1_Delivery SHALL preserve existing rows and use additive Database_Migrations for schema changes.
5. IF a required Phase_1 change would overwrite or remove existing source content or database rows, THEN THE Phase_1_Delivery SHALL stop that change and report the conflicting file path or table name for manual resolution.

### Requirement 2: Single Application and Fixed Technology Stack

**User Story:** As a developer, I want one server-rendered application with a fixed stack, so that development and deployment remain consistent and operable without additional infrastructure.

#### Acceptance Criteria

1. THE Phase_1_Delivery SHALL implement the Room_Booking_System as one NestJS TypeScript application with server-rendered Handlebars views.
2. THE Phase_1_Delivery SHALL use MySQL with InnoDB, TypeORM, Bootstrap_5, and vanilla JavaScript for the Phase_1 application.
3. THE Phase_1_Delivery SHALL exclude separate frontend and backend applications, React, Angular, Next.js, Vite, microservices, Redis, WebSockets, background workers, and paid API dependencies.
4. THE Phase_1_Delivery SHALL support direct Node.js execution and exclude Docker from the required development and deployment steps.
5. THE Phase_1_Delivery SHALL provide single-execution CLI commands for application build and automated tests.
6. WHEN the documented production build command completes successfully, THE Phase_1_Delivery SHALL produce a runnable compiled NestJS application without TypeScript compilation errors.
7. THE Phase_1_Delivery SHALL reserve PDFKit for Requirement 19 invoice generation and CSV serialization for Requirements 19 and 20 exports.

### Requirement 3: Environment Configuration and Secrets

**User Story:** As an operator, I want validated environment-based configuration, so that missing or unsafe settings stop startup without exposing secrets.

#### Acceptance Criteria

1. WHEN the Room_Booking_System starts, THE Room_Booking_System SHALL validate required database, session, cookie, rate-limit, and HTTP listener settings before accepting requests.
2. IF a required environment setting is missing or invalid, THEN THE Room_Booking_System SHALL stop startup and report the setting name and validation failure without logging the setting value.
3. THE Phase_1_Delivery SHALL provide `.env.example` containing every required setting name with non-secret placeholder values.
4. THE Phase_1_Delivery SHALL exclude `.env` files, real credentials, session secrets, password hashes, and database dumps from version-control tracking.
5. IF `NODE_ENV=production` and the configured session secret contains fewer than 32 bytes, THEN THE Room_Booking_System SHALL stop startup and report a session-secret length error.
6. THE Room_Booking_System SHALL read database credentials, session secrets, initial Administrator credentials, cookie policy, session durations, login rate-limit thresholds, and HTTP port from environment-based configuration.
7. WHEN an environment-based session duration or rate-limit value is supplied, THE Room_Booking_System SHALL reject zero, negative, non-numeric, and fractional values before accepting requests.
8. THE Room_Booking_System SHALL derive a Session_Token_Lookup_Key from the validated `SESSION_SECRET` and SHALL use that key only for keyed session-token lookup hashes, while generating Session_Record identifiers and per-session CSRF secrets from independent cryptographic randomness.

### Requirement 4: MySQL, TypeORM, and Migration Management

**User Story:** As a developer, I want versioned database migrations and explicit schema control, so that deployments preserve data and production schema changes remain reviewable.

#### Acceptance Criteria

1. THE Room_Booking_System SHALL store Phase_1 persistent data in MySQL tables using the InnoDB engine and `utf8mb4` character encoding.
2. THE Room_Booking_System SHALL set TypeORM `synchronize` to `false` in development, test, and production configurations.
3. THE Phase_1_Delivery SHALL create and change database schema exclusively through versioned Database_Migrations.
4. WHEN an operator runs the documented migration command, THE Room_Booking_System SHALL apply pending Database_Migrations in version order and record each successful migration in the TypeORM migrations table.
5. IF a Database_Migration fails, THEN THE Room_Booking_System SHALL stop the migration run, report the failed migration name and database error, and leave the failed migration unrecorded as successful.
6. WHEN a Database_Migration adds a column or table to a populated database, THE Room_Booking_System SHALL preserve existing rows and existing column values.
7. IF the configured MySQL database is unavailable during startup, THEN THE Room_Booking_System SHALL stop startup and report a database connection failure without exposing the configured password.
8. THE Phase_1_Delivery SHALL document CLI commands for migration status and migration execution, including a production backup step before migration execution.

### Requirement 5: Staff Accounts, Initial Administrator, and Roles

**User Story:** As an Administrator, I want to manage staff identities and roles through the browser, so that only authorized people can access the system and administrative access remains recoverable.

#### Acceptance Criteria

1. THE Room_Booking_System SHALL define exactly two Phase_1 roles named `Admin` and `Staff`.
2. THE Room_Booking_System SHALL expose staff-account creation only through the authenticated Administrator UI and the one-time initial Administrator bootstrap command.
3. WHEN no Staff_Account exists and an operator runs the documented bootstrap command with valid environment-supplied credentials, THE Room_Booking_System SHALL create one active Administrator with a hashed password.
4. IF a Staff_Account exists when the initial Administrator bootstrap command runs, THEN THE Room_Booking_System SHALL make no account changes and report that bootstrap is unavailable.
5. WHEN an Administrator submits a valid new-account form, THE Room_Booking_System SHALL create a Staff_Account with a unique normalized login identifier, display name, `Admin` or `Staff` role, active status, and hashed initial password.
6. IF a new or edited Staff_Account would duplicate an existing normalized login identifier, THEN THE Room_Booking_System SHALL reject the request with HTTP 409 and preserve the existing Staff_Account.
7. THE Room_Booking_System SHALL provide Administrator browser pages to list staff accounts, edit display names, assign either role, activate or deactivate accounts, and set a new initial password.
8. WHEN an Administrator creates an account or sets an initial password, THE Room_Booking_System SHALL mark the Staff_Account as requiring a password change at the next successful login.
9. IF an Administrator attempts to deactivate or demote the last active Administrator, THEN THE Room_Booking_System SHALL reject the request with HTTP 409 and preserve the Administrator role and active status.
10. WHEN an Administrator deactivates a Staff_Account, THE Room_Booking_System SHALL revoke all Session_Records for that Staff_Account before completing the response.
11. WHILE a Staff_Account is deactivated, THE Room_Booking_System SHALL reject authentication for that Staff_Account and deny access through existing Session_Cookies.

### Requirement 6: Password Security and Staff Authentication

**User Story:** As a Staff_Member, I want secure login and password management, so that account credentials remain protected and only active staff can establish sessions.

#### Acceptance Criteria

1. THE Room_Booking_System SHALL hash every staff password with Argon2id using a unique cryptographically random salt, at least 19,456 KiB of memory, at least two iterations, and parallelism of one.
2. THE Room_Booking_System SHALL store only the encoded password hash and password-hashing parameters in the Staff_Account password field.
3. WHEN a new or changed password contains fewer than 12 characters or more than 128 characters, THE Room_Booking_System SHALL reject the password with a field-level validation error.
4. WHEN valid credentials are submitted for an active Staff_Account that does not require a password change, THE Room_Booking_System SHALL create a Session_Record and redirect the Staff_Member to the authenticated landing page.
5. WHEN valid credentials are submitted for an active Staff_Account that requires a password change, THE Room_Booking_System SHALL establish a restricted session that permits only password change and logout.
6. IF submitted credentials are invalid or the Staff_Account is deactivated, THEN THE Room_Booking_System SHALL return HTTP 401 with the message `Invalid login credentials`, create no Session_Record, and reveal no account-status details.
7. WHEN an Authenticated_Staff submits a correct current password and a valid new password, THE Room_Booking_System SHALL update the password hash, clear the password-change requirement, and revoke other Session_Records for that Staff_Account.
8. IF an Authenticated_Staff submits an incorrect current password during password change, THEN THE Room_Booking_System SHALL reject the request with HTTP 400 and preserve the existing password hash and sessions.
9. THE Room_Booking_System SHALL exclude plaintext passwords, password hashes, and password-reset values from HTML responses, logs, Audit_Events, and error messages.

### Requirement 7: Server-Side Sessions and Secure Cookies

**User Story:** As a security-conscious operator, I want revocable server-side sessions and protected cookies, so that stolen or outdated browser state cannot provide indefinite access.

#### Acceptance Criteria

1. WHEN the Room_Booking_System creates a Session_Record, THE Room_Booking_System SHALL generate an opaque session identifier with at least 128 bits of cryptographic randomness, store session state in MySQL, and store only a keyed lookup hash of the opaque session identifier.
2. THE Room_Booking_System SHALL place only the opaque session identifier in the Session_Cookie and exclude Staff_Account attributes, roles, password data, and CSRF_Tokens from the cookie value.
3. THE Room_Booking_System SHALL set the Session_Cookie with `HttpOnly`, `Path=/`, `SameSite=Lax`, and no `Domain` attribute.
4. WHILE `NODE_ENV=production`, THE Room_Booking_System SHALL set the `Secure` attribute on the Session_Cookie.
5. THE Room_Booking_System SHALL expire a Session_Record after 30 minutes of inactivity and after 12 hours from creation by default, with positive environment overrides.
6. WHEN a request presents an expired, revoked, malformed, or unknown session identifier, THE Room_Booking_System SHALL deny protected access, clear the Session_Cookie, and redirect the browser to the login page.
7. WHEN authentication succeeds, THE Room_Booking_System SHALL replace any pre-authentication session identifier and invalidate the previous Session_Record before issuing the authenticated Session_Cookie.
8. WHEN an Authenticated_Staff role or password changes, THE Room_Booking_System SHALL invalidate affected Session_Records so that subsequent requests require a new authentication or password-change flow.
9. WHEN a logout form is submitted with a valid CSRF_Token, THE Room_Booking_System SHALL revoke the current Session_Record, clear the Session_Cookie, and redirect to the login page.
10. THE Room_Booking_System SHALL exclude session identifiers from URLs, HTML content, logs, and Audit_Event metadata.

### Requirement 8: Login Rate Limiting

**User Story:** As an operator, I want persistent login throttling by account and network source, so that automated password guessing receives bounded attempts without requiring Redis.

#### Acceptance Criteria

1. THE Room_Booking_System SHALL persist Login_Attempt_Records in MySQL so that rate-limit state survives application restarts.
2. IF five failed login attempts for the same normalized login identifier and source IP address occur within 15 minutes, THEN THE Room_Booking_System SHALL reject further login attempts for that identifier and IP pair for 15 minutes with HTTP 429 and a `Retry-After` header.
3. IF 20 failed login attempts from the same source IP address occur within 15 minutes across any login identifiers, THEN THE Room_Booking_System SHALL reject further login attempts from that IP address for 15 minutes with HTTP 429 and a `Retry-After` header.
4. WHERE positive environment overrides are supplied, THE Room_Booking_System SHALL use the configured attempt thresholds and window durations instead of the defaults in criteria 2 and 3.
5. WHEN authentication succeeds for a normalized login identifier and source IP address, THE Room_Booking_System SHALL clear failed-attempt records for that identifier and IP pair.
6. WHILE a login request is rate limited, THE Room_Booking_System SHALL perform no password verification and return no information about Staff_Account existence or status.
7. WHEN a login request creates or prunes Login_Attempt_Records, THE Room_Booking_System SHALL prune records older than the configured rate-limit window during that request without using a background worker.

### Requirement 9: Cross-Site Request Forgery Protection

**User Story:** As a Staff_Member, I want state-changing requests tied to my browser session, so that another website cannot submit authenticated actions on my behalf.

#### Acceptance Criteria

1. THE Room_Booking_System SHALL require a valid CSRF_Token before invoking any registered state-changing route handler, including login, logout, password change, staff-account creation, staff-account editing, role assignment, activation, deactivation, and password reset.
2. WHEN a request dispatched to a registered state-changing route contains a missing, expired, malformed, or mismatched CSRF_Token, THE Room_Booking_System SHALL reject the request with HTTP 403 before invoking the route handler or executing the requested state change.
3. WHEN authentication succeeds, THE Room_Booking_System SHALL issue a new CSRF_Token associated with the authenticated Session_Record.
4. THE Room_Booking_System SHALL render CSRF_Tokens as escaped hidden form values and exclude CSRF_Tokens from URLs, logs, and Audit_Event metadata.
5. THE Room_Booking_System SHALL enforce CSRF_Token validation independently of the Session_Cookie `SameSite` attribute.

### Requirement 10: Role-Based Authorization

**User Story:** As an operator, I want server-side authorization for every protected route, so that Staff users cannot reach Administrator functions by changing browser controls or request URLs.

#### Acceptance Criteria

1. THE Room_Booking_System SHALL permit the `Admin` role to access staff-account administration and every authenticated common page.
2. THE Room_Booking_System SHALL permit the `Staff` role to access authenticated common pages and the Staff_Member's own password-change page.
3. WHEN an unauthenticated browser request using `GET` or `HEAD` targets a protected page or an Administrator_Path, THE Room_Booking_System SHALL redirect the request to the login page without returning protected page content.
4. WHEN an Authenticated_Staff with the `Staff` role requests an Administrator_Path using any HTTP method, THE Room_Booking_System SHALL return HTTP 403 and execute no requested state change, including when no route is registered for that path and method.
5. WHEN a registered protected route has no explicit role permission, THE Room_Booking_System SHALL deny access with HTTP 403.
6. WHEN an Authenticated_Staff requests the Application_Layout, THE Room_Booking_System SHALL render navigation links only for operations permitted to the current server-side role.
7. WHEN an Administrator changes a Staff_Account role, THE Room_Booking_System SHALL revoke existing Session_Records for the affected Staff_Account and require authentication with the updated role.
8. THE Room_Booking_System SHALL enforce authorization on the server for direct URL requests, form submissions, and modified HTTP methods without relying on hidden buttons or disabled controls, including Administrator_Path requests that have no matching registered route.

### Requirement 11: Responsive Handlebars and Bootstrap Application Layout

**User Story:** As a Staff_Member with limited computer experience, I want self-explanatory browser pages that work on desktop and mobile screens, so that I can complete every staff and administrator operation without training or a separate frontend application.

#### Acceptance Criteria

1. THE Room_Booking_System SHALL render login, password-change, authenticated landing, staff-account list, staff-account form, logout, HTTP 403, HTTP 404, and HTTP 500 pages through Handlebars templates.
2. THE Room_Booking_System SHALL use Bootstrap_5 and vanilla JavaScript for layout and browser interaction without requiring a separate frontend build or runtime server.
3. THE Room_Booking_System SHALL provide browser UI access to login, logout, own-password change, staff-account creation, staff-account editing, role assignment, account activation, account deactivation, and Administrator password reset.
4. WHEN an authenticated page renders, THE Application_Layout SHALL include the product name, current Staff_Member display name, current role, role-permitted navigation, main content region, and logout form.
5. WHEN a page renders at a 320 CSS-pixel viewport width, THE Room_Booking_System SHALL keep navigation, forms, validation messages, and actions usable without overlapping controls or page-level horizontal scrolling.
6. WHEN a page renders at a 1280 CSS-pixel viewport width, THE Room_Booking_System SHALL constrain form and content line lengths and preserve visible navigation and primary actions.
7. THE Room_Booking_System SHALL associate every form input with a programmatic label, expose validation errors as text, preserve keyboard focus order, and provide a visible focus indicator.
8. THE Room_Booking_System SHALL communicate success and error states with text in addition to color.
9. WHEN template data contains Staff_Member, Guest, or other user-entered text, THE Room_Booking_System SHALL HTML-escape the text through Handlebars escaped output.
10. IF an unexpected production error occurs, THEN THE Room_Booking_System SHALL render an HTTP 500 page without stack traces, SQL statements, environment values, or secret material.
11. THE Application_Layout SHALL present exactly one visually dominant Primary_Action for the main task of each Phase 1 page and render all other actions as visually secondary.
12. THE Room_Booking_System SHALL use Plain_Language labels of no more than four words and instructions of no more than 20 words per sentence, and SHALL exclude implementation terms such as CSRF, HTTP, SQL, session hash, and database constraint from staff-facing labels, instructions, and feedback.
13. THE Application_Layout SHALL show the current page in role-permitted navigation and provide a visible, labeled route to every other destination available to the current role.
14. THE Room_Booking_System SHALL render navigation links, form controls, and action controls with a target size of at least 44 by 44 CSS pixels.
15. THE Room_Booking_System SHALL display only fields required for the current task, preselect the `Staff` role and active status for a new Staff_Account, and avoid requiring repeated entry of information already supplied in the same workflow.
16. WHEN form input is invalid, THE Room_Booking_System SHALL preserve every safe non-password value, identify each field requiring correction in Plain_Language, and keep the user on the same task without requiring unaffected fields to be entered again.
17. WHEN an Administrator requests deactivation, demotion, or an Administrator password reset, THE Room_Booking_System SHALL require an explicit confirmation step that names the affected Staff_Member, states the access consequence in Plain_Language, and provides labeled confirm and cancel actions before any state change.
18. WHEN a Phase 1 action succeeds or fails, THE Room_Booking_System SHALL display a visible Plain_Language outcome and the next available step, communicate the outcome in text in addition to color, and focus an error summary when correction is required.
19. THE Room_Booking_System SHALL expose every action required for a Core_Phase_1_Workflow as a visible labeled link or button on the page where that action is needed, without requiring hover, icon recognition, or an undocumented URL, and SHALL use icons only as supplements to text labels.
20. THE Room_Booking_System SHALL permit each Core_Phase_1_Workflow to be completed using only visible labels, instructions, feedback, and navigation, without requiring knowledge of URLs, HTTP methods, security terminology, or product-specific training.

### Requirement 12: Input Validation, Browser Security Headers, and Audit Events

**User Story:** As an operator, I want validated requests, browser security controls, and security audit records, so that malformed input and common browser attacks do not silently compromise staff operations.

#### Acceptance Criteria

1. WHEN the Room_Booking_System receives form input, THE Room_Booking_System SHALL validate field types, required fields, string lengths, allowed role values, account status values, and identifier formats using a server-side allowlist.
2. IF form input fails validation, THEN THE Room_Booking_System SHALL return HTTP 400 with field-level errors and execute no requested state change.
3. THE Room_Booking_System SHALL use TypeORM parameter binding for values in database queries and exclude request-value interpolation into raw SQL strings.
4. THE Room_Booking_System SHALL send `Content-Security-Policy` with `default-src 'self'` and `frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer` on HTML responses.
5. WHEN login succeeds or fails, logout occurs, a password changes, a Staff_Account changes, a role changes, or a session is revoked, THE Room_Booking_System SHALL create an Audit_Event containing timestamp, action, outcome, source IP address, and actor or attempted login identifier.
6. THE Room_Booking_System SHALL exclude passwords, password hashes, session identifiers, CSRF_Tokens, cookie values, and database credentials from Audit_Events and application logs.
7. WHEN an Audit_Event is created for a staff-account change, THE Room_Booking_System SHALL record the changed field names and previous and new role or account-status values without recording password values.
8. THE Room_Booking_System SHALL store Audit_Events in MySQL and provide an Administrator-only browser page to filter Audit_Events by date range, actor, action, and outcome.

### Requirement 13: Phase 1 Verification and Delivery Boundary

**User Story:** As a product owner, I want an explicit and testable Phase 1 boundary, so that the secure, simple-to-use foundation is complete before later business modules begin.

#### Acceptance Criteria

1. THE Phase_1_Delivery SHALL include automated tests for password hashing, login success and failure, deactivated accounts, session expiry and revocation, cookie attributes, CSRF rejection, role authorization, login rate limiting, environment validation, migration execution, and interface simplicity controls.
2. THE Phase_1_Delivery SHALL include browser-level tests proving that Staff users receive HTTP 403 for Administrator routes, that unauthenticated users receive no protected page content, and that Core_Phase_1_Workflows expose one Primary_Action, visible labeled controls, 44-by-44-CSS-pixel targets, forgiving forms, and explicit destructive-action confirmation.
3. WHEN the documented build, complete single-execution automated test suite, and migration commands run against an empty test database, THE Phase_1_Delivery SHALL complete every automated test successfully and produce the Phase_1 schema.
4. WHEN Phase_1 migrations run against a database containing pre-Phase_1 rows, THE Phase_1_Delivery SHALL preserve those rows and their values.
5. THE Phase_1_Delivery SHALL implement Requirements 1 through 12 as the complete Phase_1 application scope.
6. THE Phase_1_Delivery SHALL exclude Room, Guest, Booking, Food_Requirement, Invoice, Payment, PDF invoice, CSV export, dashboard, and report business entities, routes, forms, and navigation from the Phase_1 schema and application.
7. WHEN a request targets a later-phase business route outside an Administrator_Path in the Phase_1 application, THE Room_Booking_System SHALL return HTTP 404 and render no later-phase navigation or business content.
8. THE Phase_1_Delivery SHALL exclude production deployment execution and final production-hardening tasks assigned to Requirement 21 while retaining the secure Phase_1 controls in Requirements 3 through 12.
9. WHEN a request targets an Administrator_Path for which no route is registered for the requested HTTP method, THE Room_Booking_System SHALL apply Requirement 10 authorization before any HTTP 404 handling.
10. THE Phase_1_Delivery SHALL include task-based usability verification with at least five Usability_Participants covering the intended range of staff computer experience.
11. WHEN Usability_Participants attempt each Core_Phase_1_Workflow without moderator assistance, THE Phase_1_Delivery SHALL record at least 80 percent unassisted completion for that workflow, with no Critical_Usability_Error, using only visible interface text and controls as guidance.
12. THE Phase_1_Delivery SHALL evaluate simplicity using observed task completion, comprehension, and error recovery rather than participant age.

### Requirement 14: Room and Guest Management (Phase 2)

**User Story:** As a Staff_Member, I want to maintain room and guest records, so that later bookings can use accurate accommodation and contact information.

#### Acceptance Criteria

1. WHERE Phase_2 is active, THE Room_Booking_System SHALL provide Staff browser pages to create, view, search, edit, activate, and deactivate Room records with a unique room number, room type, positive integer capacity, accommodation rate, and operational status.
2. IF a Room would duplicate an existing room number, THEN THE Room_Booking_System SHALL reject the Room with HTTP 409 and preserve the existing Room.
3. WHERE Phase_2 is active, THE Room_Booking_System SHALL provide Staff browser pages to create, view, search, and edit Guest records containing full name, phone, email, address, and an optional identity-document reference.
4. WHEN a Guest search is submitted, THE Room_Booking_System SHALL match the supplied text against Guest full name, phone, email, and identity-document reference using a parameterized query.
5. IF a Room or Guest is referenced by a Booking, THEN THE Room_Booking_System SHALL deactivate or archive the record instead of deleting the referenced row.
6. WHEN Room or Guest data changes, THE Room_Booking_System SHALL create an Audit_Event containing the actor, record identifier, action, and timestamp.
7. THE Phase_1_Delivery SHALL exclude all behavior in this requirement under the boundary in Requirement 13.

### Requirement 15: Transactional Bookings and Double-Booking Prevention (Phase 3)

**User Story:** As a Staff_Member, I want room reservations to be checked atomically, so that concurrent bookings cannot reserve the same room for overlapping dates.

#### Acceptance Criteria

1. WHERE Phase_3 is active, THE Room_Booking_System SHALL provide Staff browser pages to create, view, search, modify, and cancel a Booking with a unique booking reference, Guest, Room, Stay_Interval, adult count, child count, and booking status.
2. IF a Booking departure date is on or before the arrival date, THEN THE Room_Booking_System SHALL reject the Booking with HTTP 400 and create no Booking row.
3. IF the combined adult and child count exceeds the selected Room capacity, THEN THE Room_Booking_System SHALL reject the Booking with HTTP 409 and create no Booking row.
4. WHEN the Room_Booking_System checks Room availability, THE Room_Booking_System SHALL treat two Stay_Intervals as overlapping only when the requested arrival date is before the existing departure date and the requested departure date is after the existing arrival date.
5. THE Room_Booking_System SHALL count `Confirmed` and `CheckedIn` Bookings as inventory-blocking and exclude `Cancelled`, `NoShow`, and `CheckedOut` Bookings from future-date inventory blocking.
6. WHEN two or more concurrent requests attempt to create or modify Bookings for the same Room with overlapping Stay_Intervals, THE Room_Booking_System SHALL use an InnoDB transaction and database-enforced concurrency control to confirm at most one inventory-blocking Booking and return HTTP 409 for each conflicting request.
7. WHEN a Booking creation or modification conflicts with an existing Stay_Interval, THE Room_Booking_System SHALL leave all Booking rows unchanged and identify the conflicting dates in the browser response.
8. WHEN adjacent Bookings use one Booking's departure date as another Booking's arrival date for the same Room, THE Room_Booking_System SHALL permit both Bookings.
9. WHEN a Booking changes, THE Room_Booking_System SHALL create an Audit_Event containing actor, booking reference, previous values, new values, and timestamp.
10. THE Phase_1_Delivery SHALL exclude all behavior in this requirement under the boundary in Requirement 13.

### Requirement 16: Check-In, Checkout, Cancellation, and Stay History (Phase 3)

**User Story:** As a Staff_Member, I want controlled stay-state transitions, so that arrivals, departures, cancellations, and room availability reflect actual operations.

#### Acceptance Criteria

1. WHEN an authorized Staff_Member confirms check-in for a `Confirmed` Booking with an arrival date on or before the current business date and an active Room, THE Room_Booking_System SHALL set the Booking status to `CheckedIn` and record the check-in timestamp.
2. IF a check-in request targets a Booking whose status is not `Confirmed`, THEN THE Room_Booking_System SHALL reject the request with HTTP 409 and preserve the Booking status.
3. WHEN an authorized Staff_Member confirms checkout for a `CheckedIn` Booking, THE Room_Booking_System SHALL set the Booking status to `CheckedOut`, record the checkout timestamp, and calculate billable nights from the Stay_Interval.
4. IF a checkout request targets a Booking whose status is not `CheckedIn`, THEN THE Room_Booking_System SHALL reject the request with HTTP 409 and preserve the Booking status.
5. WHEN an authorized Staff_Member cancels a `Confirmed` Booking, THE Room_Booking_System SHALL set the status to `Cancelled`, record the cancellation timestamp, and release the blocked Room inventory.
6. IF a cancellation request targets a `CheckedIn` or `CheckedOut` Booking, THEN THE Room_Booking_System SHALL reject the request with HTTP 409 and preserve the Booking status.
7. THE Room_Booking_System SHALL retain status history and Audit_Events for each Booking transition instead of deleting Booking rows.
8. THE Phase_1_Delivery SHALL exclude all behavior in this requirement under the boundary in Requirement 13.

### Requirement 17: Guest Food Requirements Without Restaurant Billing (Phase 4)

**User Story:** As a Staff_Member, I want guest dietary and meal requirements visible during a stay, so that accommodation staff can prepare for guest needs without operating a restaurant billing module.

#### Acceptance Criteria

1. WHERE Phase_4 is active, THE Room_Booking_System SHALL provide Staff browser pages to record a Food_Requirement for a Guest and Booking with requirement type, allergy or intolerance details, dietary or religious preference, notes, and applicable stay dates.
2. THE Room_Booking_System SHALL support `Vegetarian`, `Vegan`, `Allergy`, `Intolerance`, `Religious`, and `Other` Food_Requirement types.
3. WHEN a Food_Requirement is saved, THE Room_Booking_System SHALL validate that the applicable dates fall within the associated Booking Stay_Interval.
4. WHEN a Staff_Member views an active Booking or a meal-preparation list for a selected date, THE Room_Booking_System SHALL display the associated Food_Requirements and Guest names with escaped output.
5. THE Room_Booking_System SHALL exclude menu pricing, restaurant orders, restaurant charges, point-of-sale functions, and Food_Requirement charges from Invoice calculations.
6. WHEN a Food_Requirement changes, THE Room_Booking_System SHALL create an Audit_Event containing actor, Guest, Booking, changed field names, and timestamp.
7. THE Phase_1_Delivery SHALL exclude all behavior in this requirement under the boundary in Requirement 13.

### Requirement 18: Accommodation-Only Billing and Payments (Phase 5)

**User Story:** As a Staff_Member, I want accommodation invoices and recorded payments, so that room charges and outstanding balances are accurate without restaurant billing or payment-gateway integration.

#### Acceptance Criteria

1. WHERE Phase_5 is active, THE Room_Booking_System SHALL create an Invoice from a Booking using the Room accommodation rate, billable nights, configured currency, and explicitly entered accommodation taxes, discounts, or adjustments.
2. THE Room_Booking_System SHALL store monetary values as fixed-precision decimal values with two fractional digits and exclude binary floating-point arithmetic from Invoice and Payment calculations.
3. THE Room_Booking_System SHALL calculate the Invoice total as room charges plus accommodation taxes and adjustments minus discounts, and calculate the outstanding balance as the Invoice total minus recorded Payments.
4. THE Room_Booking_System SHALL exclude Food_Requirement entries, restaurant items, and non-accommodation charges from Invoice line items and totals.
5. WHEN an authorized Staff_Member issues an Invoice, THE Room_Booking_System SHALL assign a unique sequential invoice number and preserve the issued line items, totals, Guest details, and Booking details against direct editing.
6. WHEN an authorized Staff_Member records a Payment, THE Room_Booking_System SHALL store amount, currency, payment date, method, optional reference, actor, and Invoice identifier using `Cash`, `CardRecorded`, `BankTransfer`, or `Other` as the method.
7. IF a Payment amount is zero, negative, in a different currency, or greater than the outstanding balance, THEN THE Room_Booking_System SHALL reject the Payment with HTTP 409 and preserve the Invoice balance.
8. WHEN concurrent Payment requests target the same Invoice, THE Room_Booking_System SHALL serialize balance updates in an InnoDB transaction and prevent total recorded Payments from exceeding the Invoice total.
9. THE Room_Booking_System SHALL derive Invoice payment status as `Draft`, `Issued`, `PartiallyPaid`, or `Paid` from issue state and recorded Payment totals.
10. THE Room_Booking_System SHALL exclude payment-card numbers, card verification codes, magnetic-stripe data, paid payment-gateway APIs, and restaurant charges from Payment records.
11. WHEN an Invoice or Payment changes, THE Room_Booking_System SHALL create an Audit_Event containing actor, Invoice identifier, action, monetary totals, and timestamp.
12. THE Phase_1_Delivery SHALL exclude all behavior in this requirement under the boundary in Requirement 13.

### Requirement 19: PDF Invoices and Billing CSV Exports (Phase 5)

**User Story:** As a Staff_Member, I want downloadable invoice documents and billing exports, so that guests and authorized staff can receive accurate records in portable formats.

#### Acceptance Criteria

1. WHERE Phase_5 is active, THE Room_Booking_System SHALL generate Invoice PDFs with PDFKit containing property details, invoice number, issue date, Guest details, Booking and Room details, Stay_Interval, itemized accommodation charges, taxes, discounts, adjustments, Payments, and outstanding balance.
2. WHEN an authorized Staff_Member downloads an Invoice PDF, THE Room_Booking_System SHALL return `Content-Type: application/pdf` and a `Content-Disposition: attachment` filename derived from the validated invoice number.
3. THE Room_Booking_System SHALL render Invoice PDF monetary values, dates, line items, Payment totals, and outstanding balance from the same issued Invoice records used by the browser Invoice page.
4. THE Room_Booking_System SHALL exclude Food_Requirement entries, full payment-card data, password data, session data, and internal Audit_Event metadata from Invoice PDFs.
5. WHERE Phase_5 is active, THE Room_Booking_System SHALL provide authorized browser CSV exports for Invoices and Payments using the filters displayed on the corresponding list page.
6. THE Room_Booking_System SHALL generate CSV responses as UTF-8 with a header row, ISO 8601 dates, fixed-precision monetary values, and a validated attachment filename.
7. WHEN a CSV cell begins with `=`, `+`, `-`, or `@`, THE Room_Booking_System SHALL prefix the cell with an apostrophe to prevent spreadsheet-formula execution.
8. THE Room_Booking_System SHALL generate PDF and CSV responses within the initiating HTTP request without using background workers.
9. THE Phase_1_Delivery SHALL exclude all behavior in this requirement under the boundary in Requirement 13.

### Requirement 20: Operational Dashboard, Reports, and CSV Exports (Phase 6)

**User Story:** As an Administrator or Staff_Member, I want date-filtered operational and financial summaries, so that current occupancy, arrivals, departures, payments, and balances are visible without manual spreadsheet consolidation.

#### Acceptance Criteria

1. WHERE Phase_6 is active, THE Room_Booking_System SHALL provide a browser dashboard for a selected date range showing arrivals, departures, in-house Guests, occupied Room nights, available Room nights, occupancy percentage, recorded Payments, and outstanding Invoice balances.
2. WHEN available Room nights are greater than zero, THE Room_Booking_System SHALL calculate occupancy percentage as occupied Room nights divided by available Room nights multiplied by 100 and round the displayed result to two decimal places.
3. IF available Room nights equal zero for a dashboard period, THEN THE Room_Booking_System SHALL display occupancy percentage as `0.00` and preserve the other dashboard totals.
4. WHERE Phase_6 is active, THE Room_Booking_System SHALL provide date-filtered browser reports for Bookings, Room occupancy, arrivals, departures, in-house Guests, Food_Requirements, Payments, and outstanding Invoice balances.
5. WHEN an authorized user exports a report, THE Room_Booking_System SHALL apply the same filters, role permissions, date range, and sort order shown in the browser report and return the CSV controls defined in Requirement 19.
6. THE Room_Booking_System SHALL restrict financial dashboard totals, Payment reports, and outstanding-balance reports to the `Admin` role and permit operational reports to both Phase_1 roles.
7. THE Room_Booking_System SHALL calculate dashboard and report totals from the same Booking, Room, Invoice, and Payment records used by their corresponding detail pages.
8. THE Phase_1_Delivery SHALL exclude all behavior in this requirement under the boundary in Requirement 13.

### Requirement 21: Final Security and Deployment Preparation (Phase 6)

**User Story:** As an operator, I want a documented and verified production preparation process, so that the completed application can be deployed with secure settings, recoverable data, and no development schema synchronization.

#### Acceptance Criteria

1. WHERE Phase_6 is active, THE Room_Booking_System SHALL provide a production configuration checklist covering environment validation, HTTPS termination, trusted proxy settings, Secure Session_Cookies, session-secret strength, login rate limits, database credentials, and property details used on invoices.
2. WHILE `NODE_ENV=production`, THE Room_Booking_System SHALL keep TypeORM `synchronize` set to `false` and exclude automatic migration execution from HTTP startup.
3. THE Phase_1_Delivery SHALL exclude execution of this production deployment requirement until Phase_6 while retaining the Phase_1 database controls in Requirement 4.
4. WHEN the documented production preparation procedure runs, THE Room_Booking_System SHALL require a restorable database backup before pending Database_Migrations execute.
5. THE Room_Booking_System SHALL provide deployment documentation for direct Node.js execution, production build, environment configuration, migration status, migration execution, initial Administrator bootstrap, and application startup without mandatory Docker.
6. WHEN Phase_6 security verification runs, THE Room_Booking_System SHALL pass automated checks for authentication, session revocation, cookie attributes, CSRF rejection, role authorization, login rate limiting, input validation, output escaping, security headers, and CSV formula protection.
7. WHEN Phase_6 dependency verification runs, THE Room_Booking_System SHALL report known dependency vulnerabilities and block release until vulnerabilities rated high or critical have a documented remediation or accepted operator risk decision.
8. THE Room_Booking_System SHALL provide backup restoration and migration rollback procedures that identify data-loss risks and exclude destructive database reset commands from the standard deployment path.
9. WHEN production logging is enabled, THE Room_Booking_System SHALL emit structured operational and security logs without passwords, password hashes, session identifiers, CSRF_Tokens, cookie values, full payment-card data, or environment secret values.
10. THE Phase_1_Delivery SHALL exclude all behavior in this requirement under the boundary in Requirement 13.