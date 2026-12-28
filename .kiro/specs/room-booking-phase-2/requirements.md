# Requirements Document

## Introduction

This document is the authoritative delivery boundary for Phase 2 of the Room Booking and Guest Management System. It covers room and guest administration, advance and walk-in bookings, transactional availability, check-in and check-out, partial payments, cancellation policies, booking modifications, and non-billable guest food notes for one small property.

The older Phase 1 requirements numbered rooms and guests as Requirement 14, bookings and stays as Requirements 15 and 16, food requirements as Requirement 17, and billing and payments as Requirements 18 through 20. Those numbers describe the old long-range roadmap only. This new Phase 2 specification authorizes a different, combined delivery scope and supersedes that numbering for Phase 2 planning. It does not authorize invoicing, PDF output, CSV exports, dashboards, restaurant billing, or the other excluded capabilities listed below.

Phase 2 builds on the existing Phase 1 application. Existing Phase 1 source, screens, authentication, sessions, roles, CSRF protection, rate limiting, data, and working behavior remain intact. Phase 2 uses new tables and indexes only, with minimal, explicit integration additions for navigation, audit allowlists, entity registration, and module registration.

### Phase 1 Impact and Dependency Summary

The existing implementation was inspected before writing this document. It uses one NestJS application, TypeORM with `synchronize: false`, a shared data source with explicit entity and migration registries, Handlebars templates with escaped output, and the six Phase 1 tables `staff_accounts`, `session_records`, `login_attempt_records`, `login_rate_limit_buckets`, `audit_events`, and `application_bootstrap_state`.

Phase 2 depends on the existing `StaffAccount` identity, `Admin` and `Staff` roles, permission decorators and guards, navigation policy, CSRF protection, session middleware, safe error handling, audit service, local Bootstrap layout, and explicit migration registry. New tables may reference `staff_accounts` for staff actors. The only anticipated Phase 1 source additions are new navigation entries, new audit action and safe-metadata allowlist values with audit-page labels, new entities and modules in the application registries, and the new additive migration. Existing Phase 1 table definitions, password and session behavior, and existing route contracts require no change.

### Assumptions

1. The application serves one property with one room inventory and one property-wide currency. The migration seeds `INR` as the installation default; no currency conversion or multi-currency input is provided.
2. Stay dates are calendar dates. `property_settings` supplies the business time zone, seeded as `Asia/Kolkata`, and the Business_Date is the calendar date derived from the server's current clock/current instant in that time zone. Cancellation cutoffs use whole days rather than a configurable check-in time.
3. One Booking reserves one Room for one Guest. Additional occupants are counts on the Booking, not separate Guest records.
4. A Booking is confirmed when it is created; payment is optional at confirmation. Partial payment does not create a separate pending status.
5. Advance bookings may be entered for today or a future arrival. A walk-in uses the Business_Date as its arrival date and is created and checked in in one transaction.
6. Date and room changes are available only before check-in. An extension is available for a confirmed or checked-in Booking. Early check-out is available for a checked-in Booking.
7. A cancellation policy uses a whole-day cutoff and one late-charge rule. The same late-charge rule applies to a no-show. Any amount refundable after cancellation or a downward price change is displayed for manual settlement outside the application.
8. Guest preferences are reusable staff-entered notes. Food-order notes belong to a Booking and have no menu, price, quantity, charge, invoice, or payment behavior.
9. Administrator-only pages manage rooms, price overrides, and cancellation policies. Administrator and Staff users can perform guest, booking, stay, note, and payment operations.
10. The property uses direct Node.js execution and the existing single NestJS application. Phase 2 adds no separate frontend, API service, worker, cache, or external booking or payment integration.
11. The server is authoritative for current time. Staff may choose stay dates, but `today`, check-in/check-out eligibility, no-show eligibility, cancellation cutoffs, and Business_Date use the server's current instant. Browser-supplied or request-supplied dates and timestamps never set current time. Payment, Booking_Status, and Audit_Event timestamps also use server time and remain stored as UTC `DATETIME(3)` instants under the unchanged Phase 1 MySQL/TypeORM UTC configuration. Staff-facing date/time displays use the Property_Settings business time zone when a time of day is shown.
12. The property does not take online payments and has no payment gateway, hosted checkout, payment links, card processing, bank-transfer initiation or verification, payment webhook, or automatic refund integration. All money is received outside the application by staff, then registered manually by an authenticated Administrator or Staff_Member in this system. The application is an internal payment register only.
13. Every staff-facing Phase 2 date is displayed as `DD/MMM/YYYY`, with a two-digit day, an English three-letter month, and a four-digit year, such as `26/Dec/2026`. This applies to stay dates, price overrides, bookings, check-in/check-out, cancellation, payment dates, notes, and audit dates shown within Phase 2 pages. When a time of day is shown, the display is `DD/MMM/YYYY HH:mm` in `Asia/Kolkata` using a 24-hour clock, with an optional `IST` label, such as `26/Dec/2026 14:05 IST`. Existing Phase 1 screens retain their presentation except where Phase 2 content is embedded.
14. Display formatting does not change canonical relational storage or submission. Stay, price-override, and note service dates remain MySQL `DATE` values, never formatted `DD/MMM/YYYY` strings. Native `<input type="date">` controls submit `YYYY-MM-DD`; the server validates that canonical form and uses one shared display helper for staff-facing output. Audit metadata dates may remain canonical `YYYY-MM-DD` data and are formatted only when displayed. Users select dates with native controls rather than typing a locale-specific format.

## Glossary

- **Room_Booking_System**: The existing single NestJS TypeScript application, including its server-rendered interface, MySQL persistence, authentication, authorization, and Phase 2 business capabilities.
- **Phase_1_Application**: The implemented Phase 1 source, schema, routes, screens, security controls, and data that Phase 2 preserves.
- **Phase_2_Delivery**: The implementation package satisfying Requirements 1 through 14 without implementing the excluded capabilities.
- **Administrator**: A Staff_Member whose current role is `Admin`.
- **Staff_Member**: A person with an individual active Staff_Account who can authenticate to the Room_Booking_System.
- **Staff_Account**: The existing Phase 1 persistent staff identity.
- **Authenticated_Staff**: An Administrator or Staff_Member using a valid full session; restricted sessions cannot access Phase 2 routes.
- **Property_Settings**: The singleton Phase 2 settings row containing the property-wide currency code and business time zone.
- **Business_Date**: The calendar date in the Property_Settings business time zone, derived from the server's current instant; browser-supplied and request-supplied current dates and timestamps are not authoritative.
- **Canonical_Date_Input**: A strict `YYYY-MM-DD` calendar-date value submitted by a native date input and used for MySQL `DATE` persistence; it is not a locale-specific display string.
- **Date_Display_Format**: The staff-facing Phase 2 format `DD/MMM/YYYY`, with a two-digit day, English three-letter month, and four-digit year; date-time display appends 24-hour `HH:mm` in `Asia/Kolkata` with an optional `IST` label.
- **Room**: A bookable accommodation unit with a unique room number, optional room type, capacity, base nightly rate, and active status.
- **Room_Price_Override**: An Administrator-defined nightly rate for one Room over the half-open date range `[start_date, end_date)`.
- **Guest**: A person whose name, optional contact details, preferences, and booking history are recorded.
- **Guest_Preference**: A reusable, categorized staff-entered note about a Guest, such as a dietary or room preference.
- **Booking**: The persistent reservation linking one Guest, one Room, one Stay_Interval, occupancy counts, a rate snapshot, a Cancellation_Policy snapshot, and a Booking_Status.
- **Booking_Reference**: The unique human-readable identifier assigned to a Booking.
- **Stay_Interval**: The half-open date interval `[arrival_date, departure_date)`, where the arrival date is included, the departure date is excluded, and the departure date may be reused by another arrival.
- **Night**: One calendar date `d` for which `arrival_date <= d < departure_date`.
- **Booking_Night_Rate**: The immutable-by-default snapshot of the rate assigned to one Night of a Booking; controlled modifications may replace snapshots as specified in this document.
- **Advance_Booking**: A Booking created before check-in with Booking_Status `confirmed`.
- **Walk_In_Booking**: A Booking created and immediately checked in through one simple transaction, with Booking_Status `checked_in`.
- **Booking_Status**: One of `confirmed`, `checked_in`, `checked_out`, `cancelled`, or `no_show`.
- **Inventory_Occupying_Status**: The Booking_Status values `confirmed` and `checked_in`; these are the only statuses that occupy Room inventory.
- **Terminal_Booking_Status**: The Booking_Status values `checked_out`, `cancelled`, and `no_show`; these statuses occupy no inventory and permit no stay-state transition.
- **Effective_Charge**: The accommodation total for a Booking that is not cancelled or marked no-show, or the assessed cancellation charge for a `cancelled` or `no_show` Booking.
- **Payment**: An append-only internal register entry, manually recorded by an Authenticated_Staff, for a positive amount received outside the Room_Booking_System against a Booking, with a Payment_Method and no card data or online payment status.
- **Payment_Method**: One of `cash`, `card_recorded`, `bank_transfer`, or `other`; `card_recorded` identifies an offline card payment received outside the application and recorded manually, and `bank_transfer` identifies a transfer received outside the application and recorded manually.
- **Outstanding_Balance**: `max(Effective_Charge - sum(Payment amounts), 0)` for a Booking.
- **Overpayment_Amount**: `max(sum(Payment amounts) - Effective_Charge, 0)` for a Booking.
- **Cancellation_Policy**: An Administrator-managed rule containing a name, active/default state, whole-day cutoff, and late-charge type and value.
- **Cancellation_Policy_Snapshot**: The policy name, cutoff, charge type, and charge value copied to a Booking at creation.
- **Late_Cancellation_Charge**: The charge produced by the Cancellation_Policy_Snapshot after its cutoff or for a no-show, capped at the accommodation total.
- **Food_Order_Note**: A staff-entered advance food note associated with a Booking and optionally one service date, without any billing meaning.
- **Additive_Migration**: A reviewed TypeORM migration that creates new Phase 2 tables and indexes and inserts required settings or policy seed rows without changing Phase 1 tables or rows.
- **Audit_Event**: The existing Phase 1 persistent security record, extended only by allowlisted Phase 2 action names and secret-safe metadata.
- **CSRF_Token**: The existing session-bound token required on every registered state-changing Phase 2 route.

## Requirements

### Requirement 1: Phase 1 Preservation and Additive Delivery

**User Story:** As an operator, I want Phase 2 to preserve the working Phase 1 application and its data, so that new booking features do not damage secure access or existing records.

#### Acceptance Criteria

1. WHEN Phase 2 implementation starts, THE Phase_2_Delivery SHALL inspect the existing source, explicit entity and migration registries, and six Phase 1 tables before creating application files.
2. THE Phase_2_Delivery SHALL preserve existing Phase 1 source behavior, table definitions, and rows, except for the documented navigation, audit allowlist, application-module, entity-registry, and migration-registry additions.
3. THE Phase_2_Delivery SHALL implement every Phase 2 schema change through an Additive_Migration that creates only Phase 2 tables, indexes, foreign keys, and required seed rows.
4. THE Phase_2_Delivery SHALL exclude `ALTER`, `DROP`, `TRUNCATE`, `RENAME`, and changes to existing Phase 1 rows from every Phase 2 migration.
5. IF a required Phase 2 table or index name conflicts with an existing database object, THEN THE Phase_2_Delivery SHALL stop that migration and report the schema-qualified object name without replacing the existing object.
6. WHEN the Phase 2 migration runs against a database containing Phase 1 rows, THE Room_Booking_System SHALL preserve every Phase 1 row and column value.
7. THE Phase_2_Delivery SHALL exclude online booking portals, channel managers, payment gateways, hosted checkout, payment links, card processing, bank-transfer initiation or verification, payment webhooks, online payment status, automatic refund integrations, housekeeping, invoicing, PDF generation, CSV export, food billing, multi-property operation, dynamic pricing engines, loyalty programs, rate-plan hierarchies, restaurant orders, and new infrastructure services.
8. THE Phase_2_Delivery SHALL document a backup-first rollback procedure that removes only Phase 2 objects after review and leaves all Phase 1 objects and data unchanged.

### Requirement 2: Access Control, Validation, and Presentation

**User Story:** As a Staff_Member, I want Phase 2 pages to use the same secure and familiar controls as Phase 1, so that I can complete daily work without learning a new security model.

#### Acceptance Criteria

1. THE Room_Booking_System SHALL permit Administrator and Staff_Member roles to perform guest, Booking, stay, Food_Order_Note, and Payment operations.
2. THE Room_Booking_System SHALL restrict Room, Room_Price_Override, and Cancellation_Policy administration to the Administrator role.
3. THE Room_Booking_System SHALL attach explicit permission metadata to every Phase 2 route and SHALL require a valid CSRF_Token on every registered state-changing Phase 2 route.
4. WHEN an unauthenticated request targets a protected Phase 2 page, THE Room_Booking_System SHALL return no protected content and redirect the browser to login.
5. WHEN a Staff_Member requests a Phase 2 administration path, THE Room_Booking_System SHALL return HTTP 403 without invoking the requested handler.
6. IF Phase 2 form input has an invalid type, missing field, length, date, amount, status, identifier, role, or unknown field, THEN THE Room_Booking_System SHALL return HTTP 400 with field-level errors and execute no mutation.
7. THE Room_Booking_System SHALL render Phase 2 pages through Handlebars escaped output and SHALL use parameterized TypeORM queries for every request value.
8. THE Room_Booking_System SHALL use the existing responsive layout, visible text labels, keyboard focus order, text feedback, at least 44-by-44-CSS-pixel controls, and one visually dominant primary action per page.
9. WHEN a Phase 2 form is invalid, THE Room_Booking_System SHALL preserve safe non-payment and non-note values, clear no unrelated fields, and identify each correction in plain language.
10. THE Room_Booking_System SHALL exclude passwords, session identifiers, CSRF tokens, payment-card data, Guest_Preference text, and Food_Order_Note text from Phase 2 logs and error messages.
11. THE Room_Booking_System SHALL display every staff-facing Phase 2 date using Date_Display_Format and every staff-facing Phase 2 date/time as `DD/MMM/YYYY HH:mm` in `Asia/Kolkata` with a 24-hour clock and an optional `IST` label.
12. THE Room_Booking_System SHALL accept Canonical_Date_Input values from native `<input type="date">` controls, store stay, price-override, and note service dates as MySQL `DATE` values rather than formatted display strings, and validate the canonical server-side form before use.
13. THE Room_Booking_System SHALL format staff-facing Phase 2 dates and date/times through one shared server-side display helper, preserve canonical `YYYY-MM-DD` values in Audit_Event metadata, and format audit dates only when displaying Phase 2 content.

### Requirement 3: Room Administration

**User Story:** As an Administrator, I want to maintain rooms and their saleable status, so that staff can assign only valid accommodation.

#### Acceptance Criteria

1. WHEN an Administrator submits a valid new Room, THE Room_Booking_System SHALL create a Room with a unique trimmed room number, optional room type of at most 60 characters, integer capacity from 1 through 20, base nightly rate, and active status.
2. IF a Room would duplicate an existing room number under the database's case-insensitive collation, THEN THE Room_Booking_System SHALL reject the request with HTTP 409 and preserve the existing Room.
3. WHEN an Administrator edits a Room, THE Room_Booking_System SHALL validate the same fields and preserve the Room identifier and booking history.
4. IF an edited capacity is lower than the occupant count of any inventory-occupying Booking for that Room, THEN THE Room_Booking_System SHALL reject the change with HTTP 409.
5. THE Room_Booking_System SHALL deactivate and reactivate Rooms instead of deleting Rooms that are referenced by Bookings.
6. IF an Administrator requests deactivation of a Room with an inventory-occupying Booking whose departure date is after the Business_Date, THEN THE Room_Booking_System SHALL reject the request with HTTP 409 and identify the conflicting Booking_Reference.
7. WHILE a Room is inactive, THE Room_Booking_System SHALL exclude that Room from new availability results, new Bookings, walk-ins, and check-in.
8. THE Room_Booking_System SHALL display Room number, optional type, capacity, current base nightly rate, and active status on the Administrator Room list.

### Requirement 4: Configurable Room Pricing

**User Story:** As an Administrator, I want a base nightly rate and date-range price overrides, so that I can manage seasonal prices without maintaining a complex rate plan.

#### Acceptance Criteria

1. THE Room_Booking_System SHALL store one base nightly rate per Room as a decimal value from 0.00 through 9,999,999.99 in the property-wide currency.
2. WHEN an Administrator creates a Room_Price_Override, THE Room_Booking_System SHALL require a Room, a start date, an end date after the start date, and a nightly rate from 0.00 through 9,999,999.99.
3. THE Room_Booking_System SHALL apply a Room_Price_Override to a Night `d` only when `start_date <= d < end_date`.
4. IF a new or edited Room_Price_Override overlaps another override for the same Room, THEN THE Room_Booking_System SHALL reject the request with HTTP 409 and preserve the existing overrides.
5. WHEN more than one price source could apply to a Night, THE Room_Booking_System SHALL use the non-overlapping Room_Price_Override instead of the Room base nightly rate.
6. WHEN an Administrator changes or removes a Room_Price_Override, THE Room_Booking_System SHALL apply that change only to Bookings created or repriced after the change.
7. THE Room_Booking_System SHALL preserve existing Booking_Night_Rate snapshots when Room prices change.
8. THE Room_Booking_System SHALL provide Administrator pages to list, create, edit, and remove Room_Price_Overrides for a selected Room.
9. WHEN an Administrator views Room_Price_Override pages, THE Room_Booking_System SHALL display start and end dates using Date_Display_Format and render native date-input values as Canonical_Date_Input.

### Requirement 5: Guest Management and Preferences

**User Story:** As a Staff_Member, I want a searchable guest record with reusable preferences, so that repeat stays need less repeated data entry.

#### Acceptance Criteria

1. WHEN an Authenticated_Staff creates or edits a Guest, THE Room_Booking_System SHALL accept a required full name of 1 through 120 characters and optional phone, email, address, and identity-document reference fields.
2. THE Room_Booking_System SHALL enforce at most 30 characters for phone, 254 for email, 500 for address, and 120 for identity-document reference, and SHALL validate a supplied email as one email address.
3. WHEN a Guest search is submitted, THE Room_Booking_System SHALL match the supplied text against full name, phone, email, and identity-document reference using bound query parameters.
4. THE Room_Booking_System SHALL deactivate a Guest instead of deleting a Guest referenced by a Booking.
5. WHEN an Authenticated_Staff adds a Guest_Preference, THE Room_Booking_System SHALL store one category from `general`, `dietary`, `room`, or `other` and details of 1 through 1,000 characters.
6. THE Room_Booking_System SHALL associate every Guest_Preference with one Guest and SHALL display the category and details as escaped text.
7. THE Room_Booking_System SHALL exclude Guest contact values, identity-document references, and Guest_Preference details from Audit_Event metadata.
8. WHILE a Guest is inactive, THE Room_Booking_System SHALL exclude that Guest from new Bookings and walk-ins while preserving existing Bookings.

### Requirement 6: Availability, Advance Bookings, and Walk-Ins

**User Story:** As a Staff_Member, I want to find available rooms and create either an advance booking or a walk-in, so that the same room cannot be sold twice for overlapping dates.

#### Acceptance Criteria

1. WHEN availability is requested for an arrival date, departure date, and occupant count, THE Room_Booking_System SHALL return only active Rooms with sufficient capacity and no inventory-occupying Booking that satisfies `existing.arrival_date < requested.departure_date AND existing.departure_date > requested.arrival_date`.
2. IF a requested departure date is on or before the arrival date, THEN THE Room_Booking_System SHALL reject the availability request or Booking with HTTP 400.
3. THE Room_Booking_System SHALL reject a requested Stay_Interval longer than 366 Nights.
4. THE Room_Booking_System SHALL treat only `confirmed` and `checked_in` Bookings as Inventory_Occupying_Status values and SHALL exclude `cancelled`, `checked_out`, and `no_show` Bookings from inventory checks.
5. WHEN an Authenticated_Staff creates an Advance_Booking with an active Guest, an active available Room, valid occupancy, valid dates, and a Cancellation_Policy, THE Room_Booking_System SHALL create a `confirmed` Booking, a unique Booking_Reference, a Cancellation_Policy_Snapshot, and Booking_Night_Rate snapshots.
6. THE Room_Booking_System SHALL require an Advance_Booking arrival date on or after the Business_Date.
7. WHEN an Authenticated_Staff completes a walk-in form, THE Room_Booking_System SHALL set the arrival date to the Business_Date, create a `checked_in` Booking with a check-in timestamp, create its rate snapshots, and commit the create-and-check-in operation in one transaction.
8. THE Room_Booking_System SHALL require at least one adult and SHALL reject a Booking when the combined adult and child count exceeds the Room capacity.
9. IF a create, walk-in, or availability-modifying operation would overlap an inventory-occupying Booking, THEN THE Room_Booking_System SHALL return HTTP 409 and create or change no Booking row.
10. WHEN concurrent requests create or modify Bookings for the same Room and overlapping Stay_Intervals, THE Room_Booking_System SHALL serialize the inventory check and write in InnoDB transactions so that at most one inventory-occupying Booking is committed for the conflicting inventory.
11. WHEN one Booking's departure date equals another Booking's arrival date for the same Room, THE Room_Booking_System SHALL permit both Bookings.
12. THE Room_Booking_System SHALL permit a Booking to be created without a Payment.

### Requirement 7: Check-In, Check-Out, No-Show, and Status Transitions

**User Story:** As a Staff_Member, I want controlled stay transitions, so that arrivals, departures, no-shows, and room availability reflect actual operations.

#### Acceptance Criteria

1. WHEN an Authenticated_Staff confirms check-in for a `confirmed` Booking where `arrival_date <= Business_Date < departure_date` and the Room is active, THE Room_Booking_System SHALL set Booking_Status to `checked_in` and record the check-in timestamp from server time.
2. IF check-in targets any Booking_Status other than `confirmed`, an inactive Room, or a Business_Date outside the Stay_Interval, THEN THE Room_Booking_System SHALL reject the request with HTTP 409 and preserve the Booking.
3. WHEN an Authenticated_Staff confirms normal check-out for a `checked_in` Booking on its scheduled departure date, THE Room_Booking_System SHALL set Booking_Status to `checked_out`, record the check-out timestamp from server time, and release inventory occupancy.
4. IF normal check-out targets any Booking_Status other than `checked_in` or a Business_Date different from the scheduled departure date, THEN THE Room_Booking_System SHALL reject the request with HTTP 409 and preserve the Booking; early check-out uses Requirement 11.5 and a later stay requires an extension.
5. THE Room_Booking_System SHALL permit check-out with an Outstanding_Balance and SHALL continue to display that balance on the Booking.
6. WHEN an Authenticated_Staff marks a `confirmed` Booking as no-show on or after its arrival date, THE Room_Booking_System SHALL set Booking_Status to `no_show`, record the no-show timestamp from server time, release inventory, and assess the Late_Cancellation_Charge.
7. IF a no-show request targets a Booking_Status other than `confirmed` or a date before arrival, THEN THE Room_Booking_System SHALL reject the request with HTTP 409 and preserve the Booking.
8. WHILE a Booking has a Terminal_Booking_Status, THE Room_Booking_System SHALL reject check-in, check-out, cancellation, no-show, and stay-modification transitions.
9. WHEN any Booking_Status transition succeeds, THE Room_Booking_System SHALL create an Audit_Event containing the Booking identifier, previous status, new status, and actor.

### Requirement 8: Rate Snapshots, Night Calculation, and Exact Money

**User Story:** As a Staff_Member, I want each booking to keep an understandable accommodation total, so that later price changes do not silently change money already agreed.

#### Acceptance Criteria

1. THE Room_Booking_System SHALL calculate the number of Nights as the calendar-day difference between arrival date and departure date.
2. THE Room_Booking_System SHALL calculate the accommodation total as the sum of the Booking_Night_Rate values for all Nights in the current Stay_Interval.
3. THE Room_Booking_System SHALL create one Booking_Night_Rate snapshot per Night at Booking creation using the Room price rules in Requirement 4.
4. THE Room_Booking_System SHALL store the currency code on each Booking and Payment and SHALL use the single Property_Settings currency for all calculations.
5. THE Room_Booking_System SHALL perform money arithmetic with integer minor units converted to and from exact decimal strings and SHALL exclude binary floating-point arithmetic.
6. THE Room_Booking_System SHALL round a percentage-based charge half up to one minor unit and SHALL store monetary values with two fractional digits.
7. THE Room_Booking_System SHALL preserve existing Booking_Night_Rate snapshots when base rates or Room_Price_Overrides change.
8. THE Room_Booking_System SHALL preserve existing Night snapshots for unchanged dates during an extension and SHALL price only added Nights using the Room price rules at the approved extension time.
9. THE Room_Booking_System SHALL exclude taxes, discounts, food charges, restaurant charges, invoice lines, and payment-gateway amounts from the accommodation total.
10. THE Room_Booking_System SHALL display the nightly snapshots with snapshot dates as `DD/MMM/YYYY`, the accommodation total, payment total, Outstanding_Balance, and Overpayment_Amount on the Booking detail page.

### Requirement 9: Manually Recorded Partial Payments and Balances

**User Story:** As a Staff_Member, I want to manually register several partial payments received outside the application and see the remaining balance, so that cash and offline card or bank receipts are tracked accurately in one internal payment register.

#### Acceptance Criteria

1. WHEN an Authenticated_Staff manually records a valid Payment after money has been received outside the Room_Booking_System for a Booking with an Outstanding_Balance, THE Room_Booking_System SHALL append a Payment with a positive amount, Payment_Method, server timestamp, receiving Staff_Account, and property currency.
2. THE Room_Booking_System SHALL support `cash`, `card_recorded`, `bank_transfer`, and `other` Payment_Methods, where `card_recorded` means an offline card payment received outside the application and recorded manually by an Authenticated_Staff, not a card charged through the Room_Booking_System, and `bank_transfer` means a transfer received outside the application and recorded manually by an Authenticated_Staff, not a transfer initiated or verified by the Room_Booking_System.
3. THE Room_Booking_System SHALL exclude payment-card numbers, card verification codes, magnetic-stripe data, card expiry dates, payment-gateway identifiers, and free-text payment notes from Payment records.
4. THE Room_Booking_System SHALL accept only an optional non-card receipt or transfer reference of at most 120 characters with each Payment.
5. IF a Payment amount exceeds the Outstanding_Balance at the time of the locked balance check, THEN THE Room_Booking_System SHALL reject the Payment with HTTP 409 and preserve all existing Payments.
6. WHEN concurrent Payment requests target the same Booking, THE Room_Booking_System SHALL serialize balance checks and Payment inserts so that committed Payments never exceed the Effective_Charge unless a later approved reduction creates an Overpayment_Amount.
7. THE Room_Booking_System SHALL calculate the payment total as the sum of all Payment amounts and SHALL retain that total when a Booking is modified, cancelled, checked out, or marked no-show.
8. THE Room_Booking_System SHALL permit a new Payment only when the Outstanding_Balance is greater than zero, including a cancellation or no-show charge still owed.
9. THE Room_Booking_System SHALL exclude Payment update and delete routes and SHALL preserve every Payment as an append-only record.
10. WHEN a Payment is recorded, THE Room_Booking_System SHALL create an Audit_Event containing only the Booking and Payment identifiers, actor, outcome, and safe changed-field names.
11. THE Room_Booking_System SHALL provide a `Record payment` action for money received outside the application and SHALL exclude card-detail fields and `Pay online` actions from every Phase 2 page.
12. THE Room_Booking_System SHALL operate only as an internal Payment register and SHALL exclude online payment initiation, processing, verification, collection, hosted checkout, payment links, payment-gateway webhooks, online payment status, and automatic refund transactions.
13. WHEN Payment history or a Payment receipt view is displayed, THE Room_Booking_System SHALL render the Payment timestamp as `DD/MMM/YYYY HH:mm` in `Asia/Kolkata` with a 24-hour clock and an optional `IST` label.

### Requirement 10: Configurable Cancellation Policies

**User Story:** As an Administrator, I want simple cancellation rules and as a Staff_Member I want the charge shown before cancellation, so that guests receive consistent treatment without gateway refunds.

#### Acceptance Criteria

1. WHEN an Administrator creates or edits a Cancellation_Policy, THE Room_Booking_System SHALL accept a name of 1 through 80 characters, cutoff days from 0 through 365, one charge type from `none`, `fixed`, or `percent`, and a charge value valid for that type.
2. THE Room_Booking_System SHALL require a `fixed` charge from 0.00 through 9,999,999.99 and a `percent` charge from 0.00 through 100.00, and SHALL store a zero charge value for `none`.
3. THE Room_Booking_System SHALL maintain exactly one active default Cancellation_Policy for new Bookings.
4. WHEN a Booking is created, THE Room_Booking_System SHALL snapshot the selected Cancellation_Policy name, cutoff days, charge type, and charge value on the Booking.
5. THE Room_Booking_System SHALL treat cancellation as before the cutoff when `Business_Date <= arrival_date - cutoff_days` and otherwise as late.
6. THE Room_Booking_System SHALL calculate a before-cutoff cancellation charge as zero and SHALL calculate a late charge as zero for `none`, the snapshotted fixed amount for `fixed`, or the snapshotted percentage of the accommodation total rounded half up for `percent`, capped at the accommodation total.
7. WHEN an Authenticated_Staff requests cancellation of a `confirmed` Booking, THE Room_Booking_System SHALL show a confirmation containing the Guest, Stay_Interval with arrival and departure dates as `DD/MMM/YYYY`, calculated charge, payment total, resulting Outstanding_Balance, and resulting Overpayment_Amount before any mutation.
8. WHEN an Authenticated_Staff confirms cancellation, THE Room_Booking_System SHALL set Booking_Status to `cancelled`, store the assessed charge and cancellation timestamp from server time, release inventory, and preserve all Payments.
9. THE Room_Booking_System SHALL assess a no-show using the late branch of the Cancellation_Policy_Snapshot regardless of the calendar cutoff and SHALL preserve all Payments.
10. THE Room_Booking_System SHALL display an Overpayment_Amount after cancellation as an amount for manual settlement and SHALL exclude automatic refund transactions and payment-gateway refunds.
11. WHEN an Administrator changes or deactivates a Cancellation_Policy, THE Room_Booking_System SHALL leave every existing Cancellation_Policy_Snapshot unchanged.
12. WHEN a cancellation or no-show completes, THE Room_Booking_System SHALL create an Audit_Event containing the Booking identifier, previous and new status, policy identifier, and actor.

### Requirement 11: Booking Modifications and Early Check-Out

**User Story:** As a Staff_Member, I want controlled date, room, extension, and early-check-out changes, so that the reservation, price, inventory, and money received remain consistent.

#### Acceptance Criteria

1. WHEN an Authenticated_Staff submits a date change for a `confirmed` Booking, THE Room_Booking_System SHALL validate that the new arrival is on or after the Business_Date, the new departure is after the new arrival, the stay is at most 366 Nights, and the Room remains available.
2. WHEN a confirmed Booking changes dates, THE Room_Booking_System SHALL recheck inventory excluding that Booking and SHALL reprice the full new Stay_Interval using the Room price rules at approval time.
3. WHEN an Authenticated_Staff changes the Room of a `confirmed` Booking, THE Room_Booking_System SHALL require an active Room with sufficient capacity, recheck availability, and reprice the full Stay_Interval using the new Room's price rules at approval time.
4. WHEN an Authenticated_Staff extends a `confirmed` or `checked_in` Booking, THE Room_Booking_System SHALL require a later departure date, recheck inventory for the entire resulting Stay_Interval, and append snapshots only for added Nights.
5. WHEN an Authenticated_Staff confirms early check-out for a `checked_in` Booking with the Business_Date as actual departure, where `arrival_date < Business_Date < departure_date`, THE Room_Booking_System SHALL remove future Night snapshots, recalculate the accommodation total from retained Nights, set the departure date to the actual date, set Booking_Status to `checked_out`, and release inventory.
6. IF a modification targets a Booking_Status that does not permit that modification, THEN THE Room_Booking_System SHALL reject the request with HTTP 409 and preserve the Booking.
7. WHEN a date, Room, extension, or early-check-out modification is requested, THE Room_Booking_System SHALL serialize Room inventory locks and Booking locks before availability checks and writes.
8. THE Room_Booking_System SHALL preserve every Payment during a modification and SHALL display the resulting Outstanding_Balance or Overpayment_Amount before confirmation.
9. THE Room_Booking_System SHALL require explicit confirmation for a date change, Room change, extension, or early check-out that changes the accommodation total.
10. WHEN a modification succeeds, THE Room_Booking_System SHALL create an Audit_Event containing the Booking identifier, changed field names, previous and new dates or Room identifier where applicable, actor, and no Payment details.
11. THE Room_Booking_System SHALL apply the same explicit route permission, CSRF validation, and DTO validation rules to modifications as to Booking creation.
12. WHEN a modification review or confirmation page is displayed, THE Room_Booking_System SHALL show previous and new stay dates using Date_Display_Format and render native date-input values as Canonical_Date_Input.

### Requirement 12: Guest Preferences and Advance Food-Order Notes

**User Story:** As a Staff_Member, I want dietary and food notes attached to a guest or booking, so that staff can prepare without creating restaurant charges.

#### Acceptance Criteria

1. THE Room_Booking_System SHALL allow an Authenticated_Staff to create, edit, and remove Guest_Preferences within the category and length rules in Requirement 5.
2. WHEN an Authenticated_Staff adds a Food_Order_Note to a `confirmed` or `checked_in` Booking, THE Room_Booking_System SHALL store note text of 1 through 1,000 characters and an optional service date.
3. IF a supplied Food_Order_Note service date is outside the Booking Stay_Interval, THEN THE Room_Booking_System SHALL reject the note with HTTP 400 and create no note.
4. THE Room_Booking_System SHALL display Food_Order_Notes and Guest_Preferences as escaped text with the Booking and Guest, SHALL display note service dates as `DD/MMM/YYYY`, and SHALL display note date/times as `DD/MMM/YYYY HH:mm` in `Asia/Kolkata` with an optional `IST` label.
5. WHILE a Booking has a Terminal_Booking_Status, THE Room_Booking_System SHALL preserve existing notes and reject note creation, editing, and removal.
6. THE Room_Booking_System SHALL exclude menu items, prices, quantities, taxes, food charges, invoice lines, and Payment allocations from Guest_Preferences and Food_Order_Notes.
7. WHEN a Guest_Preference or Food_Order_Note changes, THE Room_Booking_System SHALL create an Audit_Event containing only the Guest, Booking, note identifier, changed field names, and actor.

### Requirement 13: Audit Integration Without Sensitive Content

**User Story:** As an Administrator, I want Phase 2 activity in the existing audit log, so that I can review operational changes without exposing guest notes or payment details.

#### Acceptance Criteria

1. THE Room_Booking_System SHALL write Phase 2 Audit_Events to the existing `audit_events` table without changing its columns or indexes.
2. THE Room_Booking_System SHALL extend the existing audit action allowlist with Room, Room_Price_Override, Guest, Guest_Preference, Booking, Food_Order_Note, Payment, Cancellation_Policy, and Booking_Status actions.
3. WHEN a Phase 2 mutation has a database transaction, THE Room_Booking_System SHALL insert its Audit_Event in that same transaction.
4. IF Phase 2 audit persistence fails, THEN THE Room_Booking_System SHALL roll back the associated Phase 2 mutation.
5. THE Room_Booking_System SHALL permit Phase 2 audit metadata to contain only allowlisted identifiers, changed field names, previous and new dates as canonical `YYYY-MM-DD` data, previous and new Booking_Status values, and Room identifiers, with display formatting applied only when Phase 2 pages render those dates.
6. THE Room_Booking_System SHALL exclude Guest contact values, identity-document references, Guest_Preference text, Food_Order_Note text, Payment amounts, Payment_Methods, payment references, card data, and raw request bodies from Audit_Event metadata.
7. THE Room_Booking_System SHALL extend the existing Administrator audit filter labels and options for Phase 2 actions while preserving existing Phase 1 audit behavior.
8. THE Room_Booking_System SHALL record the authenticated actor, source IP address, server timestamp, action, and outcome for every Phase 2 Audit_Event.

### Requirement 14: Verification, Regression Safety, and Delivery Boundary

**User Story:** As an operator, I want focused automated verification and a clear rollback boundary, so that Phase 2 can be delivered without weakening Phase 1.

#### Acceptance Criteria

1. THE Phase_2_Delivery SHALL include unit, property, database-integration, HTTP-integration, and browser tests for the Phase 2 behavior in Requirements 2 through 13, including exact shared date/date-time display formatting and canonical date persistence.
2. THE Phase_2_Delivery SHALL include concurrent database tests proving that overlapping Booking requests produce at most one inventory-occupying Booking and concurrent Payment requests do not exceed the Effective_Charge.
3. WHEN the Phase 2 migration runs against empty and Phase-1-populated database fixtures, THE Phase_2_Delivery SHALL create the Phase 2 schema and preserve all Phase 1 rows and values.
4. THE Phase_2_Delivery SHALL run the existing Phase 1 test suite and demonstrate no regression in authentication, sessions, roles, CSRF, rate limiting, staff administration, audit, or existing pages.
5. THE Phase_2_Delivery SHALL include browser tests for Administrator and Staff permissions, CSRF rejection, responsive forms, escaped guest and note text, exact `DD/MMM/YYYY` and `DD/MMM/YYYY HH:mm` staff-facing date output, canonical native date-input values, and primary guest, booking, payment, cancellation, and modification workflows.
6. THE Phase_2_Delivery SHALL include property tests for half-open date overlap, adjacent stays, rate calculation and snapshots, exact money arithmetic, payment balance invariants, cancellation calculations, and valid and invalid state transitions.
7. WHEN the documented build and single-execution test commands run, THE Phase_2_Delivery SHALL complete without TypeScript errors, failing tests, or automatic HTTP migration.
8. THE Phase_2_Delivery SHALL exclude all capabilities listed in Requirement 1.7 from the Phase 2 schema, routes, navigation, services, templates, and dependencies.