# Implementation Plan: Room Booking Phase 2 Operations

## Overview

Implement Phase 2 as an additive extension of the existing single NestJS TypeScript application. The sequence preserves Phase 1 first, then adds exact money/date primitives, Room and pricing configuration, guests, availability and bookings, stay transitions, payments, cancellation, modifications, food notes, UI integration, and final verification.

The implementation language is TypeScript because the design uses TypeScript interfaces and the existing application. Every task assumes the requirements and design documents are available. Decimal tasks are independently executable leaves; top-level tasks are epics or checkpoints. Test-related sub-tasks are optional and marked `*`; core implementation tasks are never optional. Optional tests remain required for Phase 2 sign-off.

No task may alter or drop the six Phase 1 tables, modify `.env`, enable schema synchronization, run migrations from HTTP startup, or add an excluded capability. No task may modify the existing Phase 1 specification.

## Tasks

- [x] 1. Establish the additive Phase 2 foundation
  - [x] 1.1 Re-inspect Phase 1 before creating Phase 2 application files
    - Inspect the current source, module and migration registries, six Phase 1 tables, existing tests, and local assets.
    - Record Phase 2 integration decisions and any conflict in `docs/phase-2-repository-inspection.md`; stop and name any conflicting object rather than replacing it.
    - Verify this task and the existing Phase 1 suite before continuing.
    - _Requirements: 1.1, 1.2, 1.5_

  - [x] 1.2 Define the ten Phase 2 persistence entities
    - Create TypeORM entities for `property_settings`, `rooms`, `room_price_overrides`, `cancellation_policies`, `guests`, `guest_preferences`, `bookings`, `booking_nightly_rates`, `payments`, and `booking_food_notes` using the design columns and indexes.
    - Add foreign keys only to Phase 2 tables and existing `staff_accounts`; do not edit Phase 1 entity columns.
    - Verify TypeScript compilation and entity metadata without enabling synchronization.
    - _Requirements: 1.2, 1.3, 4.1, 8.3, 9.3_

  - [x] 1.3 Create and register the additive Phase 2 migration
    - Create `Phase2Operations<timestamp>` with only the ten new tables, indexes, foreign keys, the singleton `INR`/`Asia/Kolkata` settings row, and the default cancellation policy seed.
    - Register the migration and entities in the explicit data-source registries; keep `synchronize: false`, `migrationsRun: false`, and manual `down` behavior.
    - Verify the migration SQL contains no `ALTER`, `DROP`, `TRUNCATE`, `RENAME`, or Phase 1 row mutation.
    - _Requirements: 1.2, 1.3, 1.4, 4.1, 10.3_

  - [x] 1.4 Extend existing audit allowlists and labels
    - Add the Phase 2 action names, safe changed-field names, identifier/date/status metadata, and sanitization rules to the existing audit service.
    - Extend audit-page labels and filter options without changing `audit_events` columns, indexes, or Phase 1 action behavior.
    - Verify unknown actions and arbitrary metadata keys are still rejected or discarded.
    - _Requirements: 13.1, 13.2, 13.5, 13.6, 13.7_

  - [ ]* 1.5 Add additive migration and Phase 1 preservation integration tests
    - Test empty and Phase-1-populated schemas, all sixteen tables, seed rows, migration order, conflict failure, and manual `down` behavior.
    - Snapshot every Phase 1 row and column value and verify it is unchanged; verify `audit_events` retains its exact definition.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 13.1, 14.3_

- [x] 2. Implement exact dates, money, and property settings
  - [x] 2.1 Create exact-money and stay-date primitives
    - Implement `ExactMoney` using safe integer minor units and strict decimal-string parsing/formatting, including half-up percentage charges.
    - Implement `StayDates` with strict `YYYY-MM-DD`, half-open overlap, Night enumeration, adjacency, Business_Date comparison, and the 366-Night bound.
    - Verify boundary examples before integrating these primitives into services.
    - _Requirements: 4.3, 6.1, 6.2, 6.3, 6.11, 8.1, 8.5, 8.6_

  - [x] 2.2 Implement the singleton property-settings module
    - Create `PropertySettingsService` and `PropertyModule` to read the seeded `INR` currency and `Asia/Kolkata` business time zone and derive Business_Date from an injectable server clock's current instant using `Intl.DateTimeFormat.formatToParts`.
    - Use only the server clock for `today`, check-in/check-out eligibility, no-show eligibility, and cancellation cutoffs; browser-supplied and request-supplied current dates or timestamps must never set current time.
    - Register the module without adding a settings route, environment variable, or multi-property behavior.
    - Verify a missing settings row fails safely and does not fall back to a request-supplied currency or time zone.
    - Verify server-clock sourcing and `Asia/Kolkata` date boundaries, including UTC instants immediately before and at Kolkata midnight, while Payment, status, and audit timestamps remain UTC `DATETIME(3)` instants.
    - _Requirements: 8.4, 10.5_

  - [ ]* 2.3 Write property test for exact money and half-up rounding
    - **Property 20: Money arithmetic is exact and percentage rounding is half up**
    - **Validates: Requirements 8.5, 8.6**
    - Create `test/property/phase2/exact-money.property.spec.ts` with at least 100 generated decimal and percentage cases.

  - [ ]* 2.4 Add stay-date boundary unit tests
    - Test strict parsing, leap dates, equal and reversed dates, 366/367 Nights, adjacency, and half-open overlap boundaries.
    - Derive Business_Date from injected server-clock instants at `Asia/Kolkata` midnight boundaries, including `2025-01-01T18:29:59.999Z` (1 January in Kolkata) and `2025-01-01T18:30:00.000Z` (2 January in Kolkata).
    - Verify browser- and request-supplied current dates or timestamps cannot override the server clock, and staff-facing times use `Asia/Kolkata` while stored timestamps remain UTC.
    - _Requirements: 4.3, 6.1, 6.2, 6.3, 6.11, 8.1_

- [x] 3. Implement Administrator Room management
  - [x] 3.1 Create Room DTOs, service, controller, and routes
    - Implement Admin list/new/create/edit/update/activate/deactivate routes with strict allowlists and case-insensitive uniqueness.
    - Enforce capacity against existing occupants and block deactivation while an inventory-occupying Booking departs after Business_Date.
    - Register `RoomsModule` and verify service-level create, edit, duplicate, capacity, and status cases.
    - _Requirements: 2.1, 2.2, 2.3, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8_

  - [x] 3.2 Build Room administration views
    - Create list and form views with base rate, optional type, capacity, active status, safe validation state, and one primary action.
    - Add explicit deactivation confirmation that names the Room and any conflicting Booking_Reference.
    - Verify escaped values and responsive forms before adding browser tests.
    - _Requirements: 2.7, 2.8, 2.9, 3.8_

  - [ ]* 3.3 Write property test for Room lifecycle invariants
    - **Property 7: Room writes preserve identity, uniqueness, capacity, and lifecycle rules**
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.6, 3.7**
    - Create `test/property/phase2/room-lifecycle.property.spec.ts` with at least 100 generated Room and Booking collections.

  - [x]* 3.4 Add Room HTTP and browser tests
    - Cover Admin-only access, CSRF, duplicate and capacity conflicts, deactivation confirmation, escaped room values, and inactive-room exclusion.
    - _Requirements: 2.1, 2.2, 2.3, 2.8, 3.1, 3.2, 3.4, 3.6, 3.7, 14.5_

- [x] 4. Implement configurable Room pricing
  - [x] 4.1 Create the pricing and override domain services
    - Implement base-rate resolution, non-overlapping half-open override validation, and `PricingService.resolveNightRate` under the Room lock.
    - Add exact-money validation for nightly rates and keep overrides independent of existing snapshots.
    - Verify inside, outside, adjacent, and overlapping date ranges at service level.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_

  - [x] 4.2 Add Administrator price-override routes
    - Implement create, edit, and remove endpoints nested under the Room, with explicit Admin permission, CSRF, DTO validation, and audit writes.
    - Re-run non-overlap validation in the transaction that locks the Room.
    - Verify route conflicts do not change existing overrides.
    - _Requirements: 2.1, 2.2, 2.3, 4.4, 4.8, 13.3_

  - [x] 4.3 Build price-override administration views
    - Add the override list, create/edit forms, and remove confirmation to the Room edit page with clear start and end date labels.
    - Preserve safe entries on validation errors and explain that end dates are exclusive.
    - Verify the current base rate and overrides render as exact decimal strings.
    - _Requirements: 2.7, 2.8, 2.9, 4.8_

  - [ ]* 4.4 Write property test for price-override ranges and precedence
    - **Property 8: Price overrides are valid, non-overlapping, and date-specific**
    - **Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.5**
    - Create `test/property/phase2/room-pricing.property.spec.ts` with at least 100 generated rates and date ranges.

  - [ ]* 4.5 Add Room pricing database integration tests
    - Verify `DECIMAL(12,2)` values, override constraints through the service, Room-lock behavior, and audit transaction rollback.
    - _Requirements: 4.1, 4.2, 4.4, 13.3, 13.4_

- [x] 4.9 Checkpoint - Verify foundation, rooms, and pricing
  - Ensure all implemented tests pass, ask the user if questions arise.

- [x] 5. Implement configurable cancellation policies
  - [x] 5.1 Create cancellation-policy DTOs, service, controller, and routes
    - Implement Admin list/new/create/edit/status/default routes with strict name, cutoff, type, and value validation.
    - Maintain exactly one active default in a transaction and prevent deactivation of the only active default.
    - Register `CancellationPoliciesModule` and verify service-level policy and default transitions.
    - _Requirements: 2.1, 2.2, 2.3, 10.1, 10.2, 10.3, 10.11_

  - [x] 5.2 Build cancellation-policy administration views
    - Create list and form views that explain the whole-day cutoff, late rule, and default selection in plain language.
    - Add activation, deactivation, and default-change confirmation without exposing implementation terms.
    - Verify fixed and percentage fields are conditionally understandable without requiring JavaScript.
    - _Requirements: 2.7, 2.8, 2.9, 10.1, 10.2, 10.3_

  - [ ]* 5.3 Write property test for policy validity and default selection
    - **Property 24: Cancellation policies are valid and have one active default**
    - **Validates: Requirements 10.1, 10.2, 10.3**
    - Create `test/property/phase2/cancellation-policy.property.spec.ts` with at least 100 generated policies and operation sequences.

  - [x]* 5.4 Add cancellation-policy HTTP and persistence tests
    - Cover Admin-only access, CSRF, type-specific values, default changes, deactivation conflict, and audit rollback.
    - _Requirements: 2.1, 2.2, 2.3, 10.1, 10.2, 10.3, 13.3, 13.4_

- [x] 6. Implement Guest management and reusable preferences
  - [x] 6.1 Create Guest DTOs, service, controller, and routes
    - Implement both-role list/search/new/create/detail/edit/update/status routes with strict field, email, length, and unknown-field validation.
    - Use parameterized search over the documented fields and preserve Guests referenced by Bookings through deactivation.
    - Register `GuestsModule` and verify create, edit, search, duplicate-contact, and deactivation cases.
    - _Requirements: 2.1, 2.3, 5.1, 5.2, 5.3, 5.4, 5.7, 5.8_

  - [x] 6.2 Implement Guest_Preference service and routes
    - Add create, edit, and remove operations with category allowlists, 1,000-character details, Guest ownership checks, and safe audit metadata.
    - Reject inactive or nonexistent Guest identifiers without changing another Guest's preferences.
    - Verify preference persistence and audit output contain no detail text.
    - _Requirements: 5.5, 5.6, 5.7, 12.1, 13.5, 13.6_

  - [x] 6.3 Build Guest and preference views
    - Create search/list, detail, new, and edit views with optional contact fields, preferences, and booking history.
    - Escape all values, preserve safe entries, and provide one primary action per page with visible labels.
    - Verify inactive Guests are clearly identified and excluded from new-booking selectors.
    - _Requirements: 2.7, 2.8, 2.9, 5.6, 5.8_

  - [ ]* 6.4 Write property test for Guest validation, search, and lifecycle
    - **Property 10: Guest writes and searches preserve validation and history semantics**
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.8**
    - Create `test/property/phase2/guest-lifecycle.property.spec.ts` with at least 100 generated Guests and searches.

  - [ ]* 6.5 Write property test for preference validity and ownership
    - **Property 11: Preferences are valid and owned by their Guest**
    - **Validates: Requirements 5.5, 12.1**
    - Create `test/property/phase2/guest-preferences.property.spec.ts` with at least 100 generated preference operations.

  - [ ]* 6.6 Add Guest HTTP and persistence integration tests
    - Cover both roles, validation, escaped output, parameterized search, deactivation with history, and audit rollback.
    - _Requirements: 2.1, 2.3, 2.7, 5.1, 5.2, 5.3, 5.4, 5.7, 5.8, 13.4_

  - [ ]* 6.7 Write property test for parameterized Guest search
    - **Property 5: Request values remain bound query data**
    - **Validates: Requirements 2.7, 5.3**
    - Create `test/property/phase2/query-parameterization.property.spec.ts` with at least 100 SQL-metacharacter strings against a disposable schema.

- [x] 7. Implement availability, advance bookings, and walk-ins
  - [x] 7.1 Create the availability service
    - Implement read-only availability results using active Rooms, capacity, Inventory_Occupying_Status values, and the half-open overlap predicate.
    - Add the locked writer overlap query that runs on the Room row lock and optionally excludes the Booking being modified.
    - Verify date and occupancy boundaries with repository fakes before adding HTTP routes.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.8, 6.11_

  - [x] 7.2 Create Booking references and the inventory-lock coordinator
    - Implement unique readable Booking_Reference generation with database-unique retry.
    - Implement deterministic Room-then-Booking lock ordering, one bounded deadlock retry, and safe HTTP 409 on repeated lock failure.
    - Verify lock ordering with two Rooms and no success response before commit.
    - _Requirements: 6.5, 6.9, 6.10, 11.7_

  - [x] 7.3 Implement advance and walk-in Booking creation
    - Create `BookingService` for policy snapshots, exact Night snapshots, accommodation totals, Guest/Room checks, audit writes, and transactional advance creation.
    - Implement walk-in creation as one transaction with server-derived Business_Date arrival and `checked_in` status.
    - Register `BookingsModule` and verify failures leave no Booking, snapshot, or audit rows.
    - _Requirements: 6.5, 6.6, 6.7, 6.12, 8.1, 8.2, 8.3, 8.4, 10.4_

  - [x] 7.4 Add availability and Booking controllers, DTOs, and routes
    - Implement Booking list/filter, availability, new, create, walk-in, and detail routes for both roles with explicit permissions and CSRF on posts.
    - Validate UUIDs, dates, counts, policy selection, and unknown fields; derive the actor from the existing session.
    - Verify read-only availability never reserves inventory and write routes delegate to the locking service.
    - _Requirements: 2.1, 2.3, 2.6, 6.1, 6.5, 6.7, 11.11_

  - [x] 7.5 Build availability and Booking views
    - Create availability search/results, advance form, walk-in form, Booking list, and Booking detail views.
    - Display nightly snapshots, policy summary, current status, and empty payment/balance state with one primary action per page.
    - Preserve safe form entries and escape Guest, Room, and note values.
    - _Requirements: 2.7, 2.8, 2.9, 6.1, 6.5, 6.7, 8.10_

  - [ ]* 7.6 Write property test for half-open availability
    - **Property 12: Availability uses half-open dates, current inventory statuses, and capacity**
    - **Validates: Requirements 6.1, 6.4, 6.11**
    - Create `test/property/phase2/availability.property.spec.ts` with at least 100 generated Rooms, Bookings, statuses, and candidate intervals.

  - [ ]* 7.7 Write property test for booking input boundaries
    - **Property 13: Booking inputs enforce date and occupancy boundaries**
    - **Validates: Requirements 6.2, 6.3, 6.8**
    - Create `test/property/phase2/booking-input.property.spec.ts` with at least 100 generated date and occupancy cases.

  - [ ]* 7.8 Write property test for atomic advance and walk-in creation
    - **Property 14: Advance and walk-in creation are atomic and complete**
    - **Validates: Requirements 6.5, 6.6, 6.7, 6.12**
    - Create `test/property/phase2/booking-creation.property.spec.ts` with at least 100 generated valid and failing creations.

  - [ ]* 7.9 Write property test for inventory-conflict atomicity
    - **Property 15: An inventory conflict changes no Booking state**
    - **Validates: Requirements 6.9**
    - Create `test/property/phase2/booking-conflict.property.spec.ts` with at least 100 generated conflicting operations.

  - [ ]* 7.10 Write property test for Night snapshots and accommodation totals
    - **Property 19: Night snapshots determine the accommodation total**
    - **Validates: Requirements 8.1, 8.2, 8.3, 8.4**
    - Create `test/property/phase2/booking-pricing.property.spec.ts` with at least 100 generated stays and price rules.

  - [ ]* 7.11 Write property test for price-change snapshot isolation
    - **Property 9: Price-rule changes do not rewrite existing snapshots**
    - **Validates: Requirements 4.6, 4.7, 8.7**
    - Create `test/property/phase2/price-snapshot-isolation.property.spec.ts` with at least 100 generated price edits and Bookings.

  - [ ]* 7.12 Add real MySQL inventory-concurrency integration tests
    - Race two advance creates and a create against an extension using separate connections and a barrier before the locked check.
    - Assert exactly one conflicting writer commits and the other receives HTTP 409 with no snapshots or audit rows.
    - _Requirements: 6.9, 6.10, 11.7, 14.2_

  - [x]* 7.13 Add Booking HTTP integration tests
    - Cover both roles, validation, safe form state, walk-in rollback, adjacent stays, Booking detail, policy snapshots, and no-payment creation.
    - _Requirements: 2.3, 2.6, 2.9, 6.5, 6.6, 6.7, 6.11, 6.12, 8.10, 14.5_

- [x] 8. Implement check-in and normal check-out
  - [x] 8.1 Create the stay-transition service
    - Implement check-in for eligible `confirmed` Bookings and normal check-out for `checked_in` Bookings on the scheduled departure date, with timestamp, status, audit, and required locks.
    - Reject every invalid status, date, or inactive-Room transition without changing the Booking; require an extension when the server-derived Business_Date is after departure and use the early-check-out service when it is before departure.
    - Verify the transition matrix at service level before adding routes.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.8, 7.9_

  - [x] 8.2 Add check-in and check-out controllers, DTOs, and routes
    - Implement CSRF-protected POST check-in and GET/POST check-out endpoints for both roles with explicit permissions.
    - Validate the actual check-out date and actor, and use review/confirm intents where the total can change.
    - Verify invalid requests do not call the service mutation methods.
    - _Requirements: 2.1, 2.3, 2.6, 7.1, 7.2, 7.3, 7.4, 11.11_

  - [x] 8.3 Build stay-action forms and feedback
    - Add labeled check-in and check-out actions to Booking detail and a check-out form that shows the stay, total, and resulting balance.
    - Preserve safe values and provide clear text feedback without adding a separate front-end flow.
    - Verify keyboard operation and one primary action per page.
    - _Requirements: 2.7, 2.8, 2.9, 7.5, 8.10_

  - [ ]* 8.4 Write property test for valid and invalid check-in
    - **Property 16: Check-in succeeds only for an eligible confirmed stay**
    - **Validates: Requirements 7.1, 7.2**
    - Create `test/property/phase2/check-in.property.spec.ts` with at least 100 generated statuses, dates, and Room states.

  - [ ]* 8.5 Write property test for check-out and balance preservation
    - **Property 17: Check-out terminates an active stay without erasing balances**
    - **Validates: Requirements 7.3, 7.4, 7.5**
    - Create `test/property/phase2/check-out.property.spec.ts` with at least 100 generated Bookings and balances.

  - [ ]* 8.6 Add stay-transition HTTP integration tests
    - Cover valid and invalid check-in/check-out, server-derived `Asia/Kolkata` eligibility boundaries, server-sourced UTC timestamp persistence, inventory release, balance display, audit, and CSRF.
    - _Requirements: 2.3, 7.1, 7.2, 7.3, 7.4, 7.5, 7.9, 13.3, 14.5_

- [x] 9.8 Checkpoint - Verify bookings and stay transitions
  - Ensure all implemented tests pass, ask the user if questions arise.

- [x] 9. Implement manually recorded append-only partial payments and balances
  - [x] 9.1 Create the Payment service and balance projection
    - Implement manual registration by authenticated Admin/Staff of money already received outside the application, with Booking-row locking, exact payment-total and Effective_Charge calculation, Outstanding_Balance, Overpayment_Amount, and append-only inserts.
    - Treat `card_recorded` as an offline card payment received outside the application and recorded manually, not a card charged through the application, and `bank_transfer` as a transfer received outside the application and recorded manually, not a transfer initiated or verified by the application.
    - Reject non-positive amounts, unsupported methods, card-data fields, gateway identifiers, online payment status fields, references over 120 characters, and amounts above the locked balance.
    - Register `PaymentsModule` and verify Payment history remains unchanged after status changes and no gateway client, hosted checkout, payment-link, card-processing, bank-transfer initiation or verification, webhook, online payment status, or automatic refund integration or dependency is present.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.11, 9.12_

  - [x] 9.2 Add Payment DTOs, controller, and routes
    - Implement both-role GET `Record payment` form and POST routes that manually append an externally received Payment with explicit permissions, CSRF, and strict validation.
    - Permit manual recording only when a balance exists, including cancellation or no-show charges, and audit only safe identifiers.
    - Verify no payment initiation, processing, verification, collection, update, delete, hosted-checkout, payment-link, gateway-webhook, online-status, or automatic-refund route is registered.
    - _Requirements: 2.1, 2.3, 2.6, 9.8, 9.9, 9.10, 9.11, 9.12, 11.11_

  - [x] 9.3 Build the Payment form and Booking balance panel
    - Display accommodation total, payment total, Outstanding_Balance, Overpayment_Amount, and append-only manually registered Payment history on Booking detail.
    - Use `Record payment` and `Payment received` wording for externally received money; do not use `Pay now` or `Pay online` actions.
    - Label the optional reference as a non-card receipt/transfer reference, never a gateway identifier, and never ask for card details.
    - Preserve only safe form values and make the balance understandable as text.
    - _Requirements: 2.7, 2.8, 2.9, 8.10, 9.3, 9.4, 9.7, 9.11, 9.12_

  - [ ]* 9.4 Write property test for append-only manually recorded Payment validation
    - **Property 22: Manually recorded Payments are positive, allowed-method, append-only records**
    - **Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.7, 9.8, 9.9, 9.11, 9.12**
    - Create `test/property/phase2/payment-append.property.spec.ts` with at least 100 generated externally received Payments, offline methods, and Booking states; verify no online payment capability or gateway identifier is accepted.

  - [ ]* 9.5 Write property test for overpayment prevention
    - **Property 23: Committed Payments never exceed the balance available at insertion**
    - **Validates: Requirements 9.5**
    - Create `test/property/phase2/payment-balance.property.spec.ts` with at least 100 generated balances and amount sequences.

  - [ ]* 9.6 Add concurrent Payment integration tests
    - Use two separate transactions and a barrier to submit amounts that individually fit but jointly exceed the Effective_Charge.
    - Assert one commits, one returns HTTP 409, and the Payment total never exceeds the balance available at insertion.
    - _Requirements: 9.5, 9.6, 14.2_

  - [ ]* 9.7 Add Payment HTTP integration tests
    - Cover both roles, manual recording of externally received money, offline methods, optional references, zero and excessive balances, immutable history, cancellation-charge balances, safe audits, and CSRF.
    - Verify the form uses `Record payment` wording, asks for no card details or gateway identifiers, and exposes no `Pay online` action, hosted-checkout route, payment link, gateway webhook, online payment status, or automatic refund route.
    - _Requirements: 2.3, 9.1, 9.2, 9.3, 9.4, 9.5, 9.7, 9.8, 9.9, 9.10, 9.11, 9.12, 14.5_

- [x] 10. Implement cancellation, no-show, and policy assessment
  - [x] 10.1 Create the cancellation and no-show service
    - Implement server-derived Business_Date cutoff evaluation, fixed/percentage/none charge calculation, capped Late_Cancellation_Charge, preview, cancellation, and no-show assessment using the late branch regardless of the calendar cutoff.
    - Lock Room then Booking, preserve Payments, set terminal status and timestamps, release inventory, and write safe audits in the same transaction.
    - Verify before/late boundaries and failure rollback at service level.
    - _Requirements: 7.6, 7.7, 7.8, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 10.12_

  - [x] 10.2 Add cancellation and no-show controllers, DTOs, and routes
    - Implement GET cancellation preview, CSRF-protected POST cancellation, and CSRF-protected POST no-show with explicit confirmation.
    - Reject cancellation or no-show for ineligible statuses and recompute the preview under locks before commit.
    - Verify the preview and committed charge use the same service calculation.
    - _Requirements: 2.1, 2.3, 2.6, 7.6, 7.7, 10.7, 10.8, 11.11_

  - [x] 10.3 Build cancellation and no-show views
    - Show Guest, Stay_Interval, policy rule, calculated charge, payment total, Outstanding_Balance, and Overpayment_Amount before confirmation.
    - Label manual settlement clearly and provide labeled confirm and cancel actions without refund or gateway language that implies automation.
    - Verify terminal statuses show history and no stay-transition action.
    - _Requirements: 2.7, 2.8, 2.9, 10.7, 10.10, 10.12_

  - [ ]* 10.4 Write property test for policy snapshots and charge calculation
    - **Property 25: Policy snapshots and charge calculations are isolated and deterministic**
    - **Validates: Requirements 10.4, 10.5, 10.6, 10.11**
    - Create `test/property/phase2/cancellation-charge.property.spec.ts` with at least 100 generated policies, dates, and totals.

  - [ ]* 10.5 Write property test for cancellation and no-show effects
    - **Property 26: Cancellation and no-show preserve money and release inventory**
    - **Validates: Requirements 10.7, 10.8, 10.9, 10.10**
    - Create `test/property/phase2/cancellation-effects.property.spec.ts` with at least 100 generated Bookings and Payment histories.

  - [ ]* 10.6 Write property test for terminal transitions
    - **Property 18: No-show and terminal transitions preserve their defined boundaries**
    - **Validates: Requirements 7.6, 7.7, 7.8**
    - Create `test/property/phase2/stay-state-machine.property.spec.ts` with at least 100 generated statuses and transition requests.

  - [x]* 10.7 Add cancellation and no-show integration tests
    - Cover server-clock cutoff boundaries at `Asia/Kolkata` midnight, all charge types, cap and rounding, preview/confirm consistency, Payment preservation, manual-settlement display, audit rollback, and inventory release.
    - _Requirements: 7.6, 7.7, 7.8, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 10.12, 13.4, 14.5_

- [x] 11. Implement date, Room, extension, and early-check-out modifications
  - [x] 11.1 Implement confirmed-booking date and Room changes
    - Add modification commands that lock Rooms in deterministic order, recheck full-interval availability, validate the target Room, and fully reprice at approval time.
    - Preserve Payments, compute balance changes, require confirmation when totals change, and write safe audit metadata.
    - Verify review performs no writes and failed validation leaves all snapshots unchanged.
    - _Requirements: 11.1, 11.2, 11.3, 11.7, 11.8, 11.9, 11.10, 11.11_

  - [x] 11.2 Implement extensions
    - Add extension handling for `confirmed` and `checked_in` Bookings with full-result availability checks, retained Night snapshots, and added Nights priced at approval time.
    - Reject earlier or equal departure dates and invalid statuses, and preserve Payment history and balance projections.
    - Verify extension review and commit use the same availability and price model.
    - _Requirements: 8.8, 11.4, 11.7, 11.8, 11.9, 11.10_

  - [x] 11.3 Implement early check-out
    - Validate the server-derived Business_Date as actual departure with `arrival_date < Business_Date < departure_date`, remove future snapshots, recalculate the total, set the actual departure, and transition to `checked_out`.
    - Lock Room then Booking and preserve Payments and any resulting Overpayment_Amount.
    - Verify early check-out releases inventory only after the complete transaction commits.
    - _Requirements: 7.3, 7.5, 11.5, 11.7, 11.8, 11.9, 11.10_

  - [x] 11.4 Add modification DTOs, controller routes, and review/confirm handling
    - Implement both-role GET edit/extend/check-out forms and POST date, Room, extension, and check-out routes with explicit permissions and CSRF.
    - Use allowlisted review and confirm intents; repeat all checks under locks on confirmation.
    - Verify invalid status/action pairs return HTTP 409 before mutation.
    - _Requirements: 2.1, 2.3, 2.6, 11.1, 11.4, 11.5, 11.6, 11.11_

  - [x] 11.5 Build modification and early-check-out views
    - Create date/Room edit, extension, and early-check-out forms with review pages showing old/new dates, Room, snapshots, total, and balance consequences.
    - Require labeled confirm and cancel actions for total-changing operations and escape all values.
    - Verify safe form state and keyboard behavior at both required viewport widths.
    - _Requirements: 2.7, 2.8, 2.9, 11.8, 11.9_

  - [ ]* 11.6 Write property test for modification admission
    - **Property 27: Modification admission follows the state and date matrix**
    - **Validates: Requirements 11.1, 11.6**
    - Create `test/property/phase2/modification-admission.property.spec.ts` with at least 100 generated statuses and requested changes.

  - [ ]* 11.7 Write property test for modification inventory and repricing
    - **Property 28: Approved modifications recheck inventory and reprice the defined Nights**
    - **Validates: Requirements 11.2, 11.3, 11.5**
    - Create `test/property/phase2/modification-repricing.property.spec.ts` with at least 100 generated date, Room, early-departure, and price-rule cases.

  - [ ]* 11.8 Write property test for Payment preservation and confirmation
    - **Property 29: Modifications preserve Payments and require informed confirmation**
    - **Validates: Requirements 11.8, 11.9**
    - Create `test/property/phase2/modification-confirmation.property.spec.ts` with at least 100 generated modifications and Payment histories.

  - [ ]* 11.9 Write property test for extension snapshot handling
    - **Property 21: Extension preserves existing Nights and prices only additions**
    - **Validates: Requirements 8.8, 11.4**
    - Create `test/property/phase2/extension-pricing.property.spec.ts` with at least 100 generated extensions and price changes.

  - [ ]* 11.10 Add modification concurrency integration tests
    - Race date/Room changes, extensions, early check-outs, cancellations, and new bookings that contend for the same Room locks.
    - Assert no overlapping inventory and no partially updated Booking or snapshot rows after commit or rollback.
    - _Requirements: 6.10, 11.5, 11.7, 14.2_

  - [ ]* 11.11 Add modification HTTP integration tests
    - Cover review/confirm behavior, total-increasing and total-decreasing changes, payment preservation, invalid statuses, early check-out, CSRF, and safe audit metadata.
    - _Requirements: 2.3, 2.6, 2.9, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.11, 14.5_

- [x] 12. Implement advance food-order notes without billing
  - [x] 12.1 Create Food_Order_Note DTOs, service, controller, and routes
    - Implement create, edit, and remove for `confirmed` and `checked_in` Bookings with text limits and optional service-date validation.
    - Preserve notes for terminal statuses and audit only Booking, note identifiers, changed fields, and actor.
    - Verify note operations never create a price, quantity, charge, invoice, or Payment field.
    - _Requirements: 12.2, 12.3, 12.5, 12.6, 12.7, 13.5, 13.6_

  - [x] 12.2 Build Booking food-note views
    - Add escaped note lists and forms to Booking detail with an optional service date inside the stay.
    - Show notes as read-only for terminal Bookings and keep all billing or menu wording out of the page.
    - Verify safe validation and removal confirmation without exposing note text in audit.
    - _Requirements: 2.7, 2.8, 2.9, 12.4, 12.5, 12.6_

  - [ ]* 12.3 Write property test for food-note boundaries
    - **Property 30: Food notes obey stay and lifecycle boundaries without billing**
    - **Validates: Requirements 12.2, 12.3, 12.5, 12.6**
    - Create `test/property/phase2/food-notes.property.spec.ts` with at least 100 generated notes, dates, and Booking statuses.

  - [ ]* 12.4 Add food-note integration tests
    - Cover both roles, escaped text, service-date boundaries, terminal-state preservation, safe audit metadata, and non-billing schema checks.
    - _Requirements: 2.7, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 13.6_

- [x] 13. Complete navigation, UI, security, and audit integration
  - [x] 13.1 Add Phase 2 navigation and landing actions
    - Extend the existing permission-derived navigation with Bookings and Guests for both roles, and Rooms and Cancellation policies for Admin.
    - Add role-appropriate landing actions without changing existing Phase 1 routes or labels beyond the new destinations.
    - Verify current-page indication, Staff denial of Admin links, and no excluded-feature navigation.
    - _Requirements: 1.7, 2.1, 2.2, 2.8, 14.8_

  - [x] 13.2 Complete responsive and accessible Phase 2 presentation
    - Apply the existing responsive layout to every Phase 2 page at 320 and 1280 CSS pixels, including wrapping tables, visible focus, 44-pixel targets, and one primary action.
    - Review all staff-facing labels and feedback for plain language, text outcomes, forgiving forms, and no implementation terminology; display dates and times in `Asia/Kolkata` whenever a time of day is shown.
    - Verify ordinary form submission works without JavaScript and errors focus a labeled summary.
    - _Requirements: 2.7, 2.8, 2.9, 2.10, 14.5_

  - [ ]* 13.3 Write property test for the Phase 2 authorization matrix
    - **Property 1: Phase 2 authorization matches the role matrix**
    - **Validates: Requirements 2.1, 2.2, 2.4, 2.5, 11.11**
    - Create `test/property/phase2/authorization-matrix.property.spec.ts` with at least 100 generated routes, methods, roles, and sessions.

  - [ ]* 13.4 Write property test for Phase 2 CSRF enforcement
    - **Property 2: CSRF failure prevents every Phase 2 state change**
    - **Validates: Requirements 2.3, 11.11**
    - Create `test/property/phase2/csrf-enforcement.property.spec.ts` with at least 100 generated routes, sessions, and tokens.

  - [ ]* 13.5 Write property test for input-allowlist atomicity
    - **Property 3: Invalid allowlisted input is atomic**
    - **Validates: Requirements 2.6, 11.11**
    - Create `test/property/phase2/input-allowlist.property.spec.ts` with at least 100 generated payloads and state snapshots.

  - [ ]* 13.6 Write property test for escaped Phase 2 output
    - **Property 4: User-controlled text is rendered only as escaped text**
    - **Validates: Requirements 2.7, 5.6, 12.4**
    - Create `test/property/phase2/template-escaping.property.spec.ts` with at least 100 generated markup strings across Phase 2 views.

  - [ ]* 13.7 Write property test for safe form and failure artifacts
    - **Property 6: Form state and observable failures exclude sensitive values**
    - **Validates: Requirements 2.9, 2.10**
    - Create `test/property/phase2/safe-artifacts.property.spec.ts` with at least 100 generated sensitive values and failures.

  - [ ]* 13.8 Write property test for complete secret-safe audit events
    - **Property 31: Phase 2 audit events are complete, transactional, and secret-safe**
    - **Validates: Requirements 7.9, 9.10, 10.12, 11.10, 12.7, 13.2, 13.3, 13.4, 13.5, 13.6, 13.8**
    - Create `test/property/phase2/audit-safety.property.spec.ts` with at least 100 generated actions, outcomes, and malicious metadata objects.

  - [ ]* 13.9 Add browser tests for core Phase 2 workflows
    - At 320 and 1280 pixels, exercise both roles through advance booking, walk-in, check-in/out, partial payment, cancellation, no-show, modifications, policy/Room administration, and food notes.
    - Assert permission denial, CSRF rejection, escaped text, visible focus, target sizes, one primary action, and no excluded navigation.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.7, 2.8, 6.10, 9.6, 11.7, 14.2, 14.5_

  - [ ]* 13.10 Run and record the Phase 1 regression suite
    - Run all existing Phase 1 tests and compare Phase 1 table definitions and representative rows before and after Phase 2 integration.
    - Cover authentication, sessions, roles, CSRF, rate limiting, staff administration, audit behavior, and existing pages.
    - _Requirements: 1.2, 1.6, 13.7, 14.4_

  - [ ]* 13.11 Add audit transaction-rollback integration tests
    - Force audit insert failures during Room, Guest, Booking, cancellation, and Payment mutations.
    - Verify each business mutation and audit insert rolls back together.
    - _Requirements: 13.3, 13.4_

- [x] 14. Complete delivery verification and rollback documentation
  - [x] 14.1 Document backup-first Phase 2 rollback
    - Extend the database operations documentation with Phase 2 migration order, data-preservation checks, application rollback, and manual reverse-dependency cleanup.
    - Require a restorable backup and prohibit automatic Phase 1 table or row changes.
    - Verify the documented procedure against disposable empty and populated fixtures.
    - _Requirements: 1.5, 1.6, 1.8_

  - [ ]* 14.2 Add Phase 2 delivery and non-goal smoke tests
    - Verify build and single-run commands, explicit migration registration, no HTTP auto-migration, no new environment requirement, and no prohibited dependency.
    - Scan tables, entities, routes, services, templates, dependencies, and navigation for every Requirement 1.7 exclusion, including payment gateways, hosted checkout, payment links, card processing, bank-transfer initiation or verification, payment webhooks, online payment status, and automatic refund integrations.
    - Verify property tests use at least 100 cases and the required feature/property tag.
    - _Requirements: 1.7, 2.3, 14.1, 14.6, 14.7, 14.8_

  - [ ]* 14.3 Add the final Phase 2 verification harness
    - Create a standalone Node script and `npm run verify:phase2` entry that invokes build, Jest, Playwright, migration status, and migration execution once against disposable test configuration.
    - Verify empty and Phase-1-populated migration fixtures, the complete Phase 2 schema, both concurrency suites, and the Phase 1 regression result without recursively invoking itself.
    - Record results in `docs/phase-2-verification.md`; do not run deployment, production hardening, or later-phase behavior.
    - _Requirements: 1.6, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8_

- [x] 14.4 Checkpoint - Complete Phase 2 verification
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional only for implementation scheduling. Phase 2 sign-off requires every documented property, unit, integration, browser, regression, and delivery test to exist and pass.
- Each property test uses the existing `fast-check` dependency, runs at least 100 generated cases, and uses the tag `Feature: room-booking-phase-2, Property N: <property title>`.
- Database tests use disposable schemas only. The populated fixture must contain representative rows in all six Phase 1 tables and compare every preserved value after migration.
- Every write to inventory follows Room-before-Booking lock order. Every Payment write locks the Booking. Every mutation and its Audit_Event share one transaction.
- Payment history is append-only and records only money received outside the application and manually registered by authenticated Admin/Staff. Downward price changes, cancellation, and early check-out never delete or edit Payments or issue refunds; they produce an exact Overpayment_Amount for manual settlement.
- No task adds a payment gateway, hosted checkout, payment link, card-processing integration, bank-transfer initiation or verification, payment webhook, online payment status, automatic refund integration, invoice, PDF, CSV export, dashboard, restaurant charge, online booking, channel manager, housekeeping, multi-property, or multi-currency capability. `card_recorded` and `bank_transfer` are manual register entries for receipts obtained outside the application.
- Checkpoints and top-level epics are not graph nodes. The graph contains every incomplete decimal leaf task exactly once, including optional test tasks.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.4"] },
    { "id": 2, "tasks": ["1.3", "2.1"] },
    { "id": 3, "tasks": ["1.5", "2.2"] },
    { "id": 4, "tasks": ["2.3", "2.4", "3.1", "5.1", "6.1"] },
    { "id": 5, "tasks": ["3.2", "5.2", "6.2"] },
    { "id": 6, "tasks": ["3.3", "3.4", "4.1", "5.3", "5.4", "6.3"] },
    { "id": 7, "tasks": ["4.2", "6.4", "6.5", "6.6", "6.7"] },
    { "id": 8, "tasks": ["4.3", "4.4", "4.5", "7.1"] },
    { "id": 9, "tasks": ["7.2"] },
    { "id": 10, "tasks": ["7.3", "7.6"] },
    { "id": 11, "tasks": ["7.4", "7.7"] },
    { "id": 12, "tasks": ["7.5", "7.8", "7.9", "8.1"] },
    { "id": 13, "tasks": ["7.10", "7.11", "7.12", "7.13", "8.2", "9.1"] },
    { "id": 14, "tasks": ["8.3", "8.4", "8.5", "9.2", "10.1"] },
    { "id": 15, "tasks": ["8.6", "9.3", "10.2", "12.1"] },
    { "id": 16, "tasks": ["9.4", "9.5", "9.6", "9.7", "10.3", "12.2"] },
    { "id": 17, "tasks": ["10.4", "10.5", "10.6", "10.7", "11.1", "12.3", "12.4"] },
    { "id": 18, "tasks": ["11.2"] },
    { "id": 19, "tasks": ["11.3"] },
    { "id": 20, "tasks": ["11.4", "11.9"] },
    { "id": 21, "tasks": ["11.5", "11.6", "11.7", "11.8"] },
    { "id": 22, "tasks": ["11.10", "11.11", "13.1"] },
    { "id": 23, "tasks": ["13.2"] },
    { "id": 24, "tasks": ["13.3", "13.4", "13.5", "13.6", "13.7", "13.8", "13.11"] },
    { "id": 25, "tasks": ["13.9", "13.10", "14.1"] },
    { "id": 26, "tasks": ["14.2"] },
    { "id": 27, "tasks": ["14.3"] }
  ]
}
```