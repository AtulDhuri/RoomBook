# Design Document

## Overview

This design adds the Phase 2 operational core to the existing Phase 1 NestJS application. It uses server-rendered Handlebars forms, MySQL/InnoDB, TypeORM, and the existing Admin and Staff roles. The design is intentionally limited to one property, one room inventory, one currency, a base nightly rate with non-overlapping date-range overrides, and an append-only payment ledger.

All money is received outside the application by staff and then manually registered by an authenticated Admin or Staff user. The application is an internal payment register only: it does not initiate, process, verify, or collect online payments, and it has no payment gateway, hosted checkout, payment links, card processing, bank-transfer initiation or verification, payment webhooks, online payment status, or automatic refund integration.

The authoritative scope is Requirements 1 through 14 in `room-booking-phase-2/requirements.md`. The old Phase 1 roadmap numbers are not used as Phase 2 requirement numbers. The design excludes the capabilities listed in Requirement 1.7.

All staff-facing Phase 2 dates use `DD/MMM/YYYY`, and staff-facing date/times use `DD/MMM/YYYY HH:mm` in `Asia/Kolkata` with an optional `IST` label. Native date inputs continue to submit canonical `YYYY-MM-DD` values, and MySQL continues to store canonical `DATE` or UTC `DATETIME(3)` values rather than formatted display strings. Existing Phase 1 screens retain their presentation except where Phase 2 content is embedded.

### Phase 1 Impact and Dependency Assessment

Inspection of the implemented Phase 1 code and schema found these integration points:

| Existing dependency | Phase 2 use | Required Phase 1 change |
| --- | --- | --- |
| `staff_accounts`, `StaffAccount`, and `StaffRole` | Foreign keys for creators, receivers, and note authors; existing Admin/Staff authorization | No table or entity-column change |
| `AuthenticationGuard`, `RolesGuard`, permission policies, and admin-path middleware | Every Phase 2 route uses explicit `@Roles` metadata; `/admin/rooms` and `/admin/cancellation-policies` remain Admin-only | None |
| Session middleware and `CsrfProtected` | Existing full sessions and body-only CSRF validation protect Phase 2 forms | None |
| `audit_events`, `AuditService`, and audit page | New actions and safe metadata are allowlisted; audit rows use the existing table | Extend action, changed-field, and metadata allowlists and page labels only |
| `navigation-policy.ts` and Handlebars layout | Add Bookings and Guests for both roles, plus Rooms and Cancellation policies for Admin | Add navigation entries using existing permission-map objects |
| `app.module.ts`, `data-source.ts`, and `nest-cli.json` | Register Phase 2 modules, entities, and migration; existing asset copying already covers new views | Registry and module imports only |
| Six Phase 1 tables and `Phase1Foundation1798267582675` | Phase 2 migration runs after Phase 1 and creates only new objects | No `ALTER`, `DROP`, `TRUNCATE`, `RENAME`, or Phase 1 data update |

No change is required to `.env`, environment validation, session-token derivation, password handling, login throttling, CSRF behavior, existing route paths, existing table definitions, or existing page behavior.

### Research and Design Decisions

The design research used the implemented source and schema as the primary integration evidence. It also used the [MySQL 8.0 locking-read documentation](https://dev.mysql.com/doc/refman/8.0/en/innodb-locking-reads.html) and the [TypeORM transaction documentation](https://typeorm.io/docs/transactions/). The relevant findings are:

- InnoDB `SELECT ... FOR UPDATE` is a locking read. A competing transaction waits for the locked rows and then reads the latest committed values. This is suitable for a per-room inventory mutex.
- A plain availability read is not sufficient. Every writer must follow the same lock protocol, and the overlap check and write must occur in the same transaction.
- TypeORM transaction callbacks must use the supplied transactional entity manager for all reads and writes in that transaction. Repository calls outside that manager would escape the lock boundary.
- MySQL has no simple exclusion constraint for arbitrary date-range overlap in this schema. The design therefore serializes writers on the Room row, then runs the half-open overlap predicate.
- `DATE` columns represent stay dates without time-of-day conversion. The server clock is authoritative for current time: staff may submit stay dates, but `today`, Business_Date, check-in/check-out eligibility, no-show eligibility, and cancellation cutoffs use the server's current instant. Browser-supplied and request-supplied current dates and timestamps are never authoritative.
- Business_Date is derived from the server's current instant in the seeded `Asia/Kolkata` business time zone. Payment, Booking_Status, and Audit_Event timestamps also come from the server clock and remain stored as UTC `DATETIME(3)` instants under the existing Phase 1 MySQL/TypeORM UTC configuration, which is unchanged. Staff-facing date/time displays use `Asia/Kolkata` when a time of day is shown.
- Staff-facing date display is separate from canonical storage and submission. `DATE` columns and native `<input type="date">` values remain `YYYY-MM-DD`; one shared formatter produces `DD/MMM/YYYY`, or `DD/MMM/YYYY HH:mm` for date/times in `Asia/Kolkata`. Audit metadata dates remain canonical and are formatted only for Phase 2 display.
- Exact decimal strings are parsed to integer minor units. Multiplication, addition, comparison, and rounding happen on integers; binary floating-point values are never used.

The principal decisions are:

| Concern | Decision |
| --- | --- |
| Inventory | Only `confirmed` and `checked_in` occupy a Room |
| Date semantics | Half-open `[arrival_date, departure_date)` for stays and price overrides |
| Date presentation | Canonical MySQL `DATE` and native-input `YYYY-MM-DD`; shared `DD/MMM/YYYY` display, with `DD/MMM/YYYY HH:mm` in `Asia/Kolkata` when time is shown |
| Concurrency | Lock Room rows in UUID order, then Booking rows, then perform the overlap check |
| Pricing | Snapshot every Night; later price changes do not rewrite snapshots |
| Money | Integer minor units in application logic; `DECIMAL(12,2)` in MySQL |
| Payments | Staff manually register money already received outside the application as append-only positive rows; overpayment is rejected while a balance exists |
| Reductions | Payments are never removed; a lower total produces a displayed Overpayment_Amount |
| Cancellation | Whole-day cutoff and one late rule, snapshotted at Booking creation |
| Refunds | No gateway, payment link, webhook, online status, or automatic refund transaction; staff settle any Overpayment_Amount manually outside the application |
| Food notes | Text only, associated with a Guest or Booking, with no financial fields |
| Configuration | One seeded settings row; no multi-property or multi-currency model |

## Architecture

### Runtime Integration

```mermaid
flowchart TD
    Browser[Browser forms and pages]
    Existing[Existing session, CSRF, authentication, and role pipeline]
    Rooms[Rooms and pricing module]
    Guests[Guests and preferences module]
    Bookings[Availability, bookings, stays, and modifications]
    Payments[Payment module]
    Policies[Cancellation policy module]
    Audit[Existing AuditService and audit_events]
    DB[(MySQL InnoDB)]

    Browser --> Existing
    Existing --> Rooms
    Existing --> Guests
    Existing --> Bookings
    Existing --> Payments
    Existing --> Policies
    Rooms --> DB
    Guests --> DB
    Bookings --> DB
    Payments --> DB
    Policies --> DB
    Rooms --> Audit
    Guests --> Audit
    Bookings --> Audit
    Payments --> Audit
    Policies --> Audit
    Audit --> DB
```

The existing request pipeline remains unchanged. Phase 2 controllers execute only after session resolution, method-agnostic Administrator_Path authorization, route permission checks, CSRF validation on state-changing routes, and DTO validation.

### New Source Areas

```text
src/
  property/
    property-settings.entity.ts
    property-settings.service.ts
    property.module.ts
  rooms/
    room.entity.ts
    room-price-override.entity.ts
    room.dto.ts
    pricing.service.ts
    room.service.ts
    room-price-override.service.ts
    rooms.controller.ts
    rooms.module.ts
  guests/
    guest.entity.ts
    guest-preference.entity.ts
    guest.dto.ts
    guest.service.ts
    guest-preference.service.ts
    guests.controller.ts
    guests.module.ts
  cancellation-policies/
    cancellation-policy.entity.ts
    cancellation-policy.dto.ts
    cancellation-policy.service.ts
    cancellation-policies.controller.ts
    cancellation-policies.module.ts
  bookings/
    booking.entity.ts
    booking-nightly-rate.entity.ts
    booking-food-note.entity.ts
    booking.dto.ts
    availability.service.ts
    booking-reference.service.ts
    booking.service.ts
    stay.service.ts
    booking-modification.service.ts
    cancellation.service.ts
    food-note.service.ts
    bookings.controller.ts
    bookings.module.ts
  payments/
    payment.entity.ts
    payment.dto.ts
    payment.service.ts
    payments.controller.ts
    payments.module.ts
  common/
    money/exact-money.ts
    dates/date-display.ts
    dates/stay-dates.ts
views/
  rooms/
  guests/
  bookings/
  payments/
  cancellation-policies/
test/
  unit/phase2/
  property/phase2/
  integration/phase2/
  browser/phase2/
```

`PropertyModule` exports the settings reader. `RoomsModule` exports `PricingService`. The other modules use explicit TypeORM repository registrations rather than importing one another in a circular controller/service graph. `AppModule.register` adds the new modules after the existing Phase 1 modules.

### Booking State Machine

```mermaid
stateDiagram-v2
    [*] --> confirmed: Advance booking
    [*] --> checked_in: Walk-in create and check-in
    confirmed --> checked_in: Check in within stay
    confirmed --> cancelled: Confirm cancellation
    confirmed --> no_show: Mark no-show on or after arrival
    checked_in --> checked_out: Normal or early check-out
    checked_out --> [*]
    cancelled --> [*]
    no_show --> [*]
```

`confirmed` and `checked_in` occupy inventory. `checked_out`, `cancelled`, and `no_show` are terminal and do not occupy inventory. A Booking changes dates or Room only while `confirmed`; extensions are allowed while `confirmed` or `checked_in`; early check-out is allowed while `checked_in`. Manually registered Payment rows for money received outside the application may still be appended after a terminal status only when the Effective_Charge leaves an Outstanding_Balance.

### Transaction and Concurrency Strategy

#### Lock Ordering

All inventory-affecting transactions use one order:

1. Start an InnoDB transaction using the default `REPEATABLE READ` isolation.
2. Lock every affected Room row with `SELECT ... FOR UPDATE`, ordered by ascending Room UUID. A Room change locks old and new Rooms in that deterministic order.
3. Lock the target Booking row with `SELECT ... FOR UPDATE` when the Booking already exists.
4. Lock the Guest row only to verify active status for creation; no transaction acquires a Room after a Guest lock.
5. Execute overlap, capacity, status, and balance checks using the transactional entity manager.
6. Write the Booking, snapshot, Payment, or status rows and the Audit_Event through the same manager.
7. Commit. A conflict, validation failure, audit failure, or lock failure rolls back the complete operation.

Payment creation locks only the Booking row. It never waits for a Room while holding a Booking lock. Inventory transactions acquire Rooms before Bookings, so a payment can finish without creating a room/payment deadlock. Room-price changes and Room deactivation lock the Room first and therefore cannot race a booking snapshot or inventory write.

A deadlock or lock-wait timeout may be retried once with a fresh transaction. A second failure returns a safe HTTP 409 response with no committed mutation. No operation reports success before commit.

#### Availability Predicate

The locked overlap check uses half-open dates:

```sql
SELECT b.id
FROM bookings b
WHERE b.room_id = :roomId
  AND b.status IN ('confirmed', 'checked_in')
  AND b.arrival_date < :requestedDeparture
  AND b.departure_date > :requestedArrival
FOR UPDATE
```

For a modification, `AND b.id <> :bookingId` excludes only the Booking being changed. The Room lock is the actual serialization point; the overlap query then sees all prior committed Bookings. A read-only availability page may run without locks for display, but every write repeats the check under the lock protocol.

#### Booking Creation Sequence

```mermaid
sequenceDiagram
    participant Staff
    participant Service as BookingService
    participant DB as InnoDB
    Staff->>Service: Submit advance or walk-in form
    Service->>DB: BEGIN
    Service->>DB: Lock Room FOR UPDATE
    Service->>DB: Verify active Guest and Room capacity
    Service->>DB: Locked overlap query
    alt Conflict
        Service->>DB: ROLLBACK
        Service-->>Staff: HTTP 409, no Booking
    else Available
        Service->>DB: Insert Booking and night snapshots
        Service->>DB: Insert Audit_Event
        Service->>DB: COMMIT
        Service-->>Staff: Redirect to Booking
    end
```

A walk-in uses the same sequence, sets `status = checked_in` and `checked_in_at`, and commits the create and check-in together. It does not call a separate booking engine.

#### Payment Serialization

Payment creation begins a transaction that manually registers money already received outside the application; it does not contact a gateway, charge a card, initiate or verify a bank transfer, or process an online payment notification. The transaction locks the Booking, sums its Payments, computes Effective_Charge from the locked Booking columns, and inserts only when the submitted amount is positive and no greater than Outstanding_Balance. Two concurrent manual registrations therefore cannot both spend the same balance. A later approved downward modification can create an Overpayment_Amount; no Payment is deleted or rewritten, and no automatic refund is created.

### Pricing, Balance, and Cancellation Calculations

#### Money

`ExactMoney` parses a decimal string with at most two fractional digits into an integer count of minor units. For a value with integer part `major` and two-digit fraction `minor`, the stored value is `major * 100 + minor`. Formatting reverses that operation. Database values are read as decimal strings. All sums and comparisons use safe integers; a value outside the safe-integer range is rejected.

A percentage is stored as a two-decimal percentage but converted to basis points for calculation. A charge is:

```text
charge_minor = floor((accommodation_total_minor * charge_basis_points + 5,000) / 10,000)
```

The integer expression performs round-half-up. `none` produces zero, a fixed charge uses its snapshotted minor units, and every charge is capped at the accommodation total.

#### Nightly Rates

For each date `d` in `[arrival_date, departure_date)`:

1. Find the Room_Price_Override where `start_date <= d < end_date`, if one exists.
2. Use its nightly rate; otherwise use the Room base nightly rate.
3. Insert a `booking_nightly_rates` row for `(booking_id, d)` with that rate.
4. Sum the rows to produce `accommodation_total`.

The maximum 366-Night stay and maximum 9,999,999.99 nightly rate keep the total within `DECIMAL(12,2)`. Price changes affect only Bookings created or repriced later.

#### Balances

```text
paid_total = sum(all Payment amounts)
effective_charge = assessed_cancellation_charge
                   when status is cancelled or no_show
                   otherwise accommodation_total
outstanding_balance = max(effective_charge - paid_total, 0)
overpayment_amount = max(paid_total - effective_charge, 0)
```

A new manually registered Payment requires `outstanding_balance > 0` and `payment <= outstanding_balance`. The balance is never stored as a mutable counter, so it cannot drift from the append-only Payment rows.

#### Cancellation

The policy is evaluated using Business_Date:

```text
before_cutoff = business_date <= arrival_date - cutoff_days
assessed_charge = 0                                      when before_cutoff
assessed_charge = 0                                      when late and type = none
assessed_charge = min(fixed_amount, accommodation_total) when late and type = fixed
assessed_charge = min(rounded_percentage, accommodation_total)
                                                         when late and type = percent
```

No-show uses the late-charge branch regardless of the calendar cutoff. Cancellation or no-show stores the assessed charge and status. Existing Payments remain unchanged, and the balance formulas use the new Effective_Charge.

#### Modification Repricing

- A confirmed date change reprices the complete new interval at approval time.
- A confirmed Room change reprices the complete interval using the new Room's current price rules.
- An extension preserves existing snapshots and adds only the new dates.
- Early check-out requires `arrival_date < Business_Date < departure_date`, deletes snapshots on or after Business_Date, and sums retained snapshots.
- A price-increasing change can create an Outstanding_Balance. A price-decreasing change can create an Overpayment_Amount. Neither path edits or deletes Payments.

## Components and Interfaces

### Core Services

| Component | Responsibility |
| --- | --- |
| `PropertySettingsService` | Reads the singleton currency and seeded `Asia/Kolkata` business time zone; derives Business_Date from an injectable server clock's current instant using `Intl.DateTimeFormat.formatToParts`, never from HTTP-request or browser-supplied current time |
| `ExactMoney` | Parses, formats, adds, compares, and rounds integer minor units without floating point |
| `DateDisplay` | The single staff-facing Phase 2 formatter: `DD/MMM/YYYY` and `DD/MMM/YYYY HH:mm` in `Asia/Kolkata`, with an optional `IST` label |
| `StayDates` | Validates canonical `YYYY-MM-DD`, half-open ranges, the 366-Night limit, adjacency, and overlap; exposes `formatDisplayDate` by delegating to `DateDisplay` |
| `RoomService` | Admin Room validation, uniqueness, activation, capacity and future-occupancy checks |
| `RoomPriceOverrideService` | Admin override validation, non-overlap checks, removal, and audit |
| `PricingService` | Resolves a Night rate and creates snapshots using current rules or explicit approved repricing |
| `GuestService` | Guest validation, search, activation, and history-preserving deactivation |
| `GuestPreferenceService` | Category and length validation and reusable preference CRUD |
| `AvailabilityService` | Read-only availability results and locked writer overlap checks |
| `BookingReferenceService` | Generates a readable unique reference and retries on the unique constraint |
| `BookingService` | Advance and walk-in creation, policy snapshots, and Booking detail view models |
| `StayService` | Check-in, normal check-out, no-show, and valid state transitions |
| `BookingModificationService` | Confirmed date/Room changes, extensions, and early check-out with recalculation |
| `CancellationPolicyService` | Admin policy validation, one active default, activation, and snapshots |
| `CancellationService` | Charge calculation, confirmation model, cancellation, and no-show assessment |
| `PaymentService` | Manual registration by authenticated staff of money received outside the application, locked balance checks, append-only Payments, and balance projections; no gateway or online payment behavior |
| `FoodNoteService` | Booking note validation, optional service date, terminal-status protection |
| `AuditService` | Existing transactional audit writer extended with Phase 2 safe actions and metadata |

### Shared Date Display

`DateDisplay`, implemented in `src/common/dates/date-display.ts` and exposed through `StayDates.formatDisplayDate`, is the only staff-facing Phase 2 date formatter. It uses `Intl.DateTimeFormat.formatToParts` with locale `en-GB` and time zone `Asia/Kolkata`.

- `formatDisplayDate(canonicalDate)` accepts only a validated `YYYY-MM-DD` value. It reads the calendar-date parts and constructs a stable midday UTC instant before formatting with `day: '2-digit'`, `month: 'short'`, and `year: 'numeric'`. The midday construction prevents the `Asia/Kolkata` conversion from moving the calendar date. A fixed English month map (`Jan` through `Dec`) normalizes the `month` part if an ICU locale variant differs, and the helper assembles `DD/MMM/YYYY`, for example `26/Dec/2026`. A MySQL `DATE` value is never parsed as a locale-specific display string or stored in formatted form.
- `formatDisplayDateTime(instant)` formats the server-supplied UTC instant in `Asia/Kolkata` with the same date parts plus `hour: '2-digit'`, `minute: '2-digit'`, and `hourCycle: 'h23'`. It produces `DD/MMM/YYYY HH:mm`, for example `26/Dec/2026 14:05`, with an optional ` IST` suffix. The server clock remains the only source of current time.
- View models carry canonical values and display strings separately. A native `<input type="date">` always receives `value="YYYY-MM-DD"`; text in lists, summaries, reviews, booking details, confirmation pages, notes, payment history, and embedded Phase 2 audit content uses `DateDisplay`. Where helpful, forms include visible text such as `Dates are shown as 26/Dec/2026. Use the date picker.` Staff are not required to type a locale-specific value into a native date input.
- Audit metadata dates remain canonical `YYYY-MM-DD` strings and are formatted only when Phase 2 content displays them. Existing Phase 1 screens, including the existing audit page outside embedded Phase 2 content, keep their current presentation.

Controllers are thin adapters. They parse allowlisted DTOs, resolve the existing session actor, call one service, and render a view or redirect. They do not calculate totals, assemble SQL, or decide inventory from browser-provided values.

### Authorization Matrix

| Operation | Admin | Staff | Anonymous or restricted |
| --- | --- | --- | --- |
| Room and price-override administration | Allow | HTTP 403 | Login redirect or HTTP 403 |
| Cancellation-policy administration | Allow | HTTP 403 | Login redirect or HTTP 403 |
| Guest and preference operations | Allow | Allow | Login redirect or HTTP 403 |
| Availability, advance booking, walk-in | Allow | Allow | Login redirect or HTTP 403 |
| Check-in, check-out, no-show, cancellation | Allow | Allow | Login redirect or HTTP 403 |
| Date, Room, extension, early-check-out modification | Allow | Allow | Login redirect or HTTP 403 |
| Food-order notes | Allow | Allow | Login redirect or HTTP 403 |
| Manual payment registration and balance viewing | Allow | Allow | Login redirect or HTTP 403 |

Every route also carries `@Roles(StaffRole.Admin)` or `@Roles(StaffRole.Admin, StaffRole.Staff)`. Every POST route carries `@CsrfProtected()`. Missing permission metadata remains denied by the existing guards.

### Route Inventory

| Route | Access | CSRF | Purpose |
| --- | --- | --- | --- |
| `GET /admin/rooms` | Admin | No | List Rooms |
| `GET /admin/rooms/new` | Admin | No | New Room form |
| `POST /admin/rooms` | Admin | Yes | Create Room |
| `GET /admin/rooms/:id/edit` | Admin | No | Edit Room and price overrides |
| `POST /admin/rooms/:id` | Admin | Yes | Save Room fields |
| `POST /admin/rooms/:id/status` | Admin | Yes | Activate or deactivate with confirmation |
| `POST /admin/rooms/:id/prices` | Admin | Yes | Create Room_Price_Override |
| `POST /admin/rooms/:id/prices/:overrideId` | Admin | Yes | Edit Room_Price_Override |
| `POST /admin/rooms/:id/prices/:overrideId/delete` | Admin | Yes | Remove Room_Price_Override |
| `GET /admin/cancellation-policies` | Admin | No | List policies |
| `GET /admin/cancellation-policies/new` | Admin | No | New policy form |
| `POST /admin/cancellation-policies` | Admin | Yes | Create policy |
| `GET /admin/cancellation-policies/:id/edit` | Admin | No | Edit policy |
| `POST /admin/cancellation-policies/:id` | Admin | Yes | Save policy |
| `POST /admin/cancellation-policies/:id/status` | Admin | Yes | Activate or deactivate policy |
| `POST /admin/cancellation-policies/:id/default` | Admin | Yes | Select the one active default |
| `GET /guests` | Admin, Staff | No | Search and list Guests |
| `GET /guests/new` | Admin, Staff | No | New Guest form |
| `POST /guests` | Admin, Staff | Yes | Create Guest |
| `GET /guests/:id` | Admin, Staff | No | Guest, preferences, and booking history |
| `GET /guests/:id/edit` | Admin, Staff | No | Edit Guest |
| `POST /guests/:id` | Admin, Staff | Yes | Save Guest |
| `POST /guests/:id/status` | Admin, Staff | Yes | Activate or deactivate Guest |
| `POST /guests/:id/preferences` | Admin, Staff | Yes | Add Guest_Preference |
| `POST /guests/:id/preferences/:preferenceId` | Admin, Staff | Yes | Edit Guest_Preference |
| `POST /guests/:id/preferences/:preferenceId/delete` | Admin, Staff | Yes | Remove Guest_Preference |
| `GET /bookings` | Admin, Staff | No | Filter Bookings by date, status, or reference |
| `GET /bookings/availability` | Admin, Staff | No | Search available Rooms |
| `GET /bookings/new` | Admin, Staff | No | Advance Booking form |
| `POST /bookings` | Admin, Staff | Yes | Create Advance_Booking |
| `GET /bookings/walk-in` | Admin, Staff | No | Walk-in form |
| `POST /bookings/walk-in` | Admin, Staff | Yes | Create and check in |
| `GET /bookings/:id` | Admin, Staff | No | Booking, snapshots, balances, notes, and actions |
| `GET /bookings/:id/edit` | Admin, Staff | No | Confirmed date and Room change forms |
| `POST /bookings/:id/dates` | Admin, Staff | Yes | Review or confirm date change |
| `POST /bookings/:id/room` | Admin, Staff | Yes | Review or confirm Room change |
| `GET /bookings/:id/extend` | Admin, Staff | No | Extension form |
| `POST /bookings/:id/extend` | Admin, Staff | Yes | Review or confirm extension |
| `POST /bookings/:id/check-in` | Admin, Staff | Yes | Confirm check-in |
| `GET /bookings/:id/check-out` | Admin, Staff | No | Check-out and early-check-out form |
| `POST /bookings/:id/check-out` | Admin, Staff | Yes | Confirm normal or early check-out |
| `GET /bookings/:id/cancel` | Admin, Staff | No | Cancellation charge and balance preview |
| `POST /bookings/:id/cancel` | Admin, Staff | Yes | Confirm cancellation |
| `POST /bookings/:id/no-show` | Admin, Staff | Yes | Confirm no-show and charge |
| `POST /bookings/:id/food-notes` | Admin, Staff | Yes | Add Food_Order_Note |
| `POST /bookings/:id/food-notes/:noteId` | Admin, Staff | Yes | Edit Food_Order_Note |
| `POST /bookings/:id/food-notes/:noteId/delete` | Admin, Staff | Yes | Remove Food_Order_Note |
| `GET /bookings/:id/payments/new` | Admin, Staff | No | `Record payment` form for money received outside the application, with current balance |
| `POST /bookings/:id/payments` | Admin, Staff | Yes | Manually register an externally received Payment |

There are no Phase 2 JSON endpoints, public booking routes, payment update/delete routes, hosted-checkout routes, payment links, payment-gateway webhooks, online payment status routes, card-processing routes, bank-transfer initiation or verification routes, automatic refund routes, invoice routes, or food-billing routes. Payment pages ask only for the externally received amount, method, and optional non-card receipt or transfer reference; they do not ask for card details or offer `Pay now` or `Pay online` actions. POST intents use an allowlisted `review` or `confirm` value. Review validates and renders a calculation without mutation; confirm repeats validation and calculation under locks.

### Validation Rules

| Input | Rule |
| --- | --- |
| Identifiers | Canonical UUID strings; invalid values return HTTP 400 |
| Room number | Trimmed, 1-20 characters, unique under `utf8mb4_unicode_ci` |
| Room type | Optional, trimmed, at most 60 characters |
| Capacity | Decimal integer 1-20; adult count at least 1; child count 0-19; total within capacity |
| Canonical stay dates | Native `<input type="date">` submits strict `YYYY-MM-DD`; the server validates it and persists MySQL `DATE`, with departure after arrival and at most 366 Nights; text displays as `DD/MMM/YYYY` |
| Check-out date | Native input and submitted value remain `YYYY-MM-DD`; normal check-out uses the scheduled departure date; early check-out uses a Business_Date with `arrival_date < Business_Date < departure_date`; a later stay requires an extension; review and confirmation text displays `DD/MMM/YYYY` |
| Canonical override dates | Native inputs submit strict `YYYY-MM-DD`; the server persists MySQL `DATE` with `start_date < end_date` and no overlap for the same Room; lists and review text display `DD/MMM/YYYY` |
| Nightly rate | Decimal string with at most two fractional digits, 0.00-9,999,999.99 |
| Payment amount | Decimal string with at most two fractional digits, greater than zero and no greater than the locked Outstanding_Balance |
| Payment method | `cash`, `card_recorded` (offline card payment received outside the application and manually recorded, not charged through the app), `bank_transfer` (transfer received outside the application and manually recorded, not initiated or verified by the app), or `other` |
| Payment reference | Optional trimmed text, at most 120 characters; labeled as a non-card receipt/transfer reference, never a payment-gateway identifier; no card details are requested |
| Policy name | Trimmed, 1-80 characters |
| Cutoff | Decimal integer 0-365 days |
| Policy charge | `none`, `fixed`, or `percent`; fixed 0.00-9,999,999.99; percent 0.00-100.00 |
| Guest fields | Name 1-120; phone 30; email 254 and valid when supplied; address 500; identity reference 120 |
| Preference | Category allowlist; details 1-1,000 characters after control-character normalization |
| Food note | Text 1-1,000 characters; optional service date submitted as `YYYY-MM-DD`, persisted as MySQL `DATE`, validated inside the Stay_Interval, and displayed as `DD/MMM/YYYY` |
| Staff-facing date display | Every Phase 2 stay, override, booking, status, cancellation, note, payment, and embedded audit date uses `DateDisplay` and `DD/MMM/YYYY`; no formatted date string is persisted |
| Staff-facing date-time display | Server UTC instants render as `DD/MMM/YYYY HH:mm` in `Asia/Kolkata` with `hourCycle: 'h23'` and an optional `IST` label |
| Audit metadata dates | Remain canonical `YYYY-MM-DD` data in metadata and are formatted only when displayed in Phase 2 content |
| Unknown fields | Rejected rather than copied into commands or entities |

Text normalization trims surrounding whitespace, converts CRLF to LF for multiline notes, and rejects NUL and disallowed control characters. Handlebars still escapes every stored value when rendered. Payment references are never placed in Audit_Event metadata.

The CSRF guard consumes the body-only `_csrf` field before DTO parsing. The parser then removes that framework field before its unknown-field check. Review/confirm routes allowlist one separate `intent` field with values `review` or `confirm`; no other extra form key is ignored.

### Audit Integration

The existing `AuditAction` and `AUDIT_ACTIONS` allowlists add the Phase 2 actions. Existing `AuditService.record` remains the only writer, and Phase 2 passes the transaction's entity manager.

The safe metadata allowlist adds only:

- `bookingId`, `bookingReference`, `guestId`, `roomId`, `previousRoomId`, `newRoomId`, `paymentId`, `policyId`, `overrideId`, and `noteId`;
- `previousArrivalDate`, `newArrivalDate`, `previousDepartureDate`, and `newDepartureDate` as validated `YYYY-MM-DD` strings;
- `previousBookingStatus` and `newBookingStatus`;
- existing `changedFields`, with Phase 2 field names such as `arrivalDate`, `departureDate`, `roomId`, `status`, `serviceDate`, and `payment`.

No monetary value is added to audit metadata. This avoids turning the audit log into a second payment ledger. The Payment table is the financial record.

| Area | Canonical actions |
| --- | --- |
| Rooms | `room_created`, `room_updated`, `room_deactivated`, `room_reactivated` |
| Prices | `room_price_override_created`, `room_price_override_updated`, `room_price_override_removed` |
| Guests | `guest_created`, `guest_updated`, `guest_deactivated`, `guest_reactivated` |
| Preferences | `guest_preference_created`, `guest_preference_updated`, `guest_preference_removed` |
| Bookings | `booking_created`, `booking_modified`, `booking_checked_in`, `booking_checked_out`, `booking_cancelled`, `booking_no_show` |
| Food notes | `booking_food_note_created`, `booking_food_note_updated`, `booking_food_note_removed` |
| Payments | `payment_recorded` |
| Policies | `cancellation_policy_created`, `cancellation_policy_updated`, `cancellation_policy_deactivated`, `cancellation_policy_reactivated`, `cancellation_policy_default_changed` |

The audit controller adds plain-language labels for these actions. `toAuditEventView` continues to rebuild metadata through the sanitizer so legacy or directly inserted rows cannot expose arbitrary keys.

## Data Models

All Phase 2 tables use InnoDB and `utf8mb4`. Application-generated identifiers are UUID `CHAR(36)` values. Payment, Booking_Status, audit, and other timestamps are sourced from the server clock and stored as UTC `DATETIME(3)` instants using the unchanged Phase 1 MySQL/TypeORM UTC configuration. Business dates are calendar dates in `Asia/Kolkata`; staff-facing date/time displays use `Asia/Kolkata` when a time of day is shown. Monetary values are `DECIMAL(12,2)`. Foreign keys use `ON DELETE RESTRICT ON UPDATE RESTRICT`. The migration creates no later-phase or excluded-feature table.

### `property_settings`

| Column | Type and constraint | Purpose |
| --- | --- | --- |
| `id` | `TINYINT`, primary key, fixed 1 | Singleton row |
| `currency_code` | `CHAR(3)`, not null, default `INR` | Property-wide currency |
| `business_timezone` | `VARCHAR(64)`, not null, default `Asia/Kolkata` | IANA time zone used for Business_Date |
| `updated_at` | `DATETIME(3)`, not null | Maintenance timestamp |

The migration seeds one row with `INR` and `Asia/Kolkata`. Phase 2 has no settings route, so per-request or per-Booking currency or time-zone selection is impossible.

### `rooms`

| Column | Type and constraint | Purpose |
| --- | --- | --- |
| `id` | `CHAR(36)`, primary key | Room identifier |
| `room_number` | `VARCHAR(20)`, not null, unique | Display and canonical room number |
| `room_type` | `VARCHAR(60)`, null | Optional familiar room category |
| `capacity` | `SMALLINT UNSIGNED`, not null | Maximum total occupants |
| `base_nightly_rate` | `DECIMAL(12,2)`, not null | Default Night rate |
| `is_active` | `BOOLEAN`, not null | New-sale availability |
| `created_at`, `updated_at` | `DATETIME(3)`, not null | Audit timestamps |

Indexes: unique `UQ_rooms_room_number`, and `IDX_rooms_active_number (is_active, room_number)`.

### `room_price_overrides`

| Column | Type and constraint | Purpose |
| --- | --- | --- |
| `id` | `CHAR(36)`, primary key | Override identifier |
| `room_id` | `CHAR(36)`, not null, foreign key | Owning Room |
| `start_date` | `DATE`, not null | Inclusive first Night |
| `end_date` | `DATE`, not null | Exclusive end date |
| `nightly_rate` | `DECIMAL(12,2)`, not null | Override rate |
| `created_at`, `updated_at` | `DATETIME(3)`, not null | Audit timestamps |

Indexes: `IDX_room_price_overrides_room_dates (room_id, start_date, end_date)`. The service runs under the Room lock to reject overlapping rows.

### `cancellation_policies`

| Column | Type and constraint | Purpose |
| --- | --- | --- |
| `id` | `CHAR(36)`, primary key | Policy identifier |
| `name` | `VARCHAR(80)`, not null | Staff-facing name |
| `cutoff_days` | `SMALLINT UNSIGNED`, not null | Whole-day cutoff |
| `late_charge_type` | `ENUM('none','fixed','percent')`, not null | Late rule type |
| `late_charge_value` | `DECIMAL(12,2)`, not null | Fixed amount or percentage |
| `is_default` | `BOOLEAN`, not null | Default for new Bookings |
| `is_active` | `BOOLEAN`, not null | Selectable status |
| `created_at`, `updated_at` | `DATETIME(3)`, not null | Audit timestamps |

Indexes: `IDX_cancellation_policies_active_default (is_active, is_default)`. A transaction clears the previous default and sets the new one. The migration seeds one active default named `Standard cancellation`, with a one-day cutoff and a 100 percent late charge. The seed is only a starting rule; Administrators can replace it.

### `guests`

| Column | Type and constraint | Purpose |
| --- | --- | --- |
| `id` | `CHAR(36)`, primary key | Guest identifier |
| `full_name` | `VARCHAR(120)`, not null | Display and search name |
| `phone` | `VARCHAR(30)`, null | Optional contact |
| `email` | `VARCHAR(254)`, null | Optional contact |
| `address` | `VARCHAR(500)`, null | Optional address |
| `identity_document_reference` | `VARCHAR(120)`, null | Optional reference, never audited |
| `is_active` | `BOOLEAN`, not null | New-booking eligibility |
| `created_at`, `updated_at` | `DATETIME(3)`, not null | Audit timestamps |

Indexes: `IDX_guests_full_name`, `IDX_guests_phone`, `IDX_guests_email`, and `IDX_guests_active_name (is_active, full_name)`. Search uses parameterized `LIKE` predicates and escaped output.

### `guest_preferences`

| Column | Type and constraint | Purpose |
| --- | --- | --- |
| `id` | `CHAR(36)`, primary key | Preference identifier |
| `guest_id` | `CHAR(36)`, not null, foreign key | Owning Guest |
| `category` | `ENUM('general','dietary','room','other')`, not null | Preference category |
| `details` | `VARCHAR(1000)`, not null | Escaped note text |
| `created_by_staff_account_id` | `CHAR(36)`, not null, foreign key | Staff author |
| `created_at`, `updated_at` | `DATETIME(3)`, not null | Audit timestamps |

Index: `IDX_guest_preferences_guest_category (guest_id, category)`.

### `bookings`

| Column | Type and constraint | Purpose |
| --- | --- | --- |
| `id` | `CHAR(36)`, primary key | Booking identifier |
| `booking_reference` | `VARCHAR(24)`, not null, unique | Human-readable reference |
| `guest_id` | `CHAR(36)`, not null, foreign key | Guest |
| `room_id` | `CHAR(36)`, not null, foreign key | Reserved Room |
| `arrival_date` | `DATE`, not null | Inclusive arrival |
| `departure_date` | `DATE`, not null | Exclusive departure |
| `adult_count` | `SMALLINT UNSIGNED`, not null | Adults |
| `child_count` | `SMALLINT UNSIGNED`, not null | Children |
| `status` | `ENUM('confirmed','checked_in','checked_out','cancelled','no_show')`, not null | Booking_Status |
| `currency_code` | `CHAR(3)`, not null | Currency snapshot |
| `accommodation_total` | `DECIMAL(12,2)`, not null | Sum of current Night snapshots |
| `cancellation_policy_id` | `CHAR(36)`, null, foreign key | Source policy reference |
| `cancellation_policy_name` | `VARCHAR(80)`, not null | Policy name snapshot |
| `cancellation_cutoff_days` | `SMALLINT UNSIGNED`, not null | Cutoff snapshot |
| `cancellation_charge_type` | `ENUM('none','fixed','percent')`, not null | Charge-rule snapshot |
| `cancellation_charge_value` | `DECIMAL(12,2)`, not null | Charge-value snapshot |
| `assessed_cancellation_charge` | `DECIMAL(12,2)`, null | Charge set by cancellation or no-show |
| `booked_at` | `DATETIME(3)`, not null | Creation time |
| `checked_in_at`, `checked_out_at`, `cancelled_at`, `no_show_at` | `DATETIME(3)`, null | State timestamps |
| `created_by_staff_account_id`, `updated_by_staff_account_id` | `CHAR(36)`, not null, foreign keys | Staff actors |
| `created_at`, `updated_at` | `DATETIME(3)`, not null | Audit timestamps |

Indexes:

- unique `UQ_bookings_booking_reference`;
- `IDX_bookings_room_status_dates (room_id, status, arrival_date, departure_date)`;
- `IDX_bookings_guest_arrival (guest_id, arrival_date)`;
- `IDX_bookings_status_arrival (status, arrival_date)`;
- `IDX_bookings_created_by (created_by_staff_account_id)`.

The overlap query uses the room/status/date index. The Room row lock, rather than an index alone, prevents two writers from both passing an empty result.

### `booking_nightly_rates`

| Column | Type and constraint | Purpose |
| --- | --- | --- |
| `booking_id` | `CHAR(36)`, not null, foreign key | Owning Booking |
| `stay_date` | `DATE`, not null | Night date |
| `nightly_rate` | `DECIMAL(12,2)`, not null | Rate snapshot |

Primary key: `(booking_id, stay_date)`. This prevents duplicate Night rows and makes total recalculation deterministic.

### `payments`

Each row is an internal register entry, manually recorded by an authenticated Admin or Staff user, for money already received outside the application. The table has no card-data, gateway-response, hosted-checkout, payment-link, webhook, online-status, or automatic-refund columns.

| Column | Type and constraint | Purpose |
| --- | --- | --- |
| `id` | `CHAR(36)`, primary key | Payment identifier |
| `booking_id` | `CHAR(36)`, not null, foreign key | Booking against which the externally received money is registered |
| `amount` | `DECIMAL(12,2)`, not null | Positive amount received outside the application and manually registered |
| `currency_code` | `CHAR(3)`, not null | Currency snapshot |
| `method` | `ENUM('cash','card_recorded','bank_transfer','other')`, not null | Manual receipt method; `card_recorded` is an offline card payment, and `bank_transfer` is a transfer received outside the application |
| `external_reference` | `VARCHAR(120)`, null | Optional non-card receipt or transfer reference; never a payment-gateway identifier |
| `paid_at` | `DATETIME(3)`, not null | Server timestamp of the manual registration |
| `received_by_staff_account_id` | `CHAR(36)`, not null, foreign key | Authenticated Staff_Account that registered the external receipt |
| `created_at` | `DATETIME(3)`, not null | Insert timestamp |

Index: `IDX_payments_booking_paid_at (booking_id, paid_at)`. There are no update routes and no `updated_at` column.

### `booking_food_notes`

| Column | Type and constraint | Purpose |
| --- | --- | --- |
| `id` | `CHAR(36)`, primary key | Note identifier |
| `booking_id` | `CHAR(36)`, not null, foreign key | Associated Booking and Guest |
| `service_date` | `DATE`, null | Optional date inside the Stay_Interval |
| `note_text` | `VARCHAR(1000)`, not null | Escaped food note |
| `created_by_staff_account_id` | `CHAR(36)`, not null, foreign key | Staff author |
| `created_at`, `updated_at` | `DATETIME(3)`, not null | Audit timestamps |

Indexes: `IDX_booking_food_notes_booking_date (booking_id, service_date)`.

### Additive Migration and Rollback

`Phase2Operations<timestamp>` is registered after the Phase 1 migration. Its `up` method:

1. Creates the ten Phase 2 tables above, their indexes, and foreign keys.
2. Seeds `property_settings` with `INR` and `Asia/Kolkata`.
3. Seeds the default cancellation policy.
4. Leaves every Phase 1 table and row untouched.

Its `down` method is deliberately manual, matching the Phase 1 safety convention. The operations documentation requires a backup and verification that Phase 2 data is no longer needed before an operator drops only Phase 2 tables in reverse dependency order. It never drops or alters a Phase 1 table. A runtime rollback disables Phase 2 navigation and routes first; the old Phase 1 schema remains usable.

### Cross-Table Invariants

- A Booking references one active-at-creation Guest and one active-at-creation Room; later deactivation does not rewrite history.
- Every Booking has exactly one Night snapshot for each date in its current Stay_Interval and no snapshot outside it.
- `accommodation_total` equals the sum of those snapshots.
- Only `confirmed` and `checked_in` rows participate in availability.
- Payment rows are immutable internal register entries for money received outside the application and share the Booking currency; they are not online payment instructions, gateway transactions, or automatic refunds.
- A terminal status cannot transition to another stay status.
- Every mutation has an Audit_Event in the same transaction.
- Guest and Room deactivation preserves existing Bookings; no Phase 2 route hard-deletes a referenced Guest, Room, Booking, or policy.
## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Reflection and Consolidation

The acceptance-criteria prework was consolidated into the following non-redundant properties:

- Guest preferences and Booking food notes remain separate where their ownership and lifecycle differ, but share one escaping property.
- Room validity, duplicate handling, capacity, deactivation, and inactive-state behavior form two related lifecycle properties rather than repeating the same state model.
- Price precedence and non-overlap are one pricing-configuration property; snapshot isolation is separate because it concerns existing Bookings.
- Night enumeration, total summation, snapshot completeness, and currency consistency form one pricing-snapshot property. Exact money and rounding remain separate because they are independent arithmetic invariants.
- Advance creation and walk-in creation share one atomic-creation property with different expected statuses.
- Check-in, check-out, no-show, and terminal-state transitions form four state-machine properties.
- Payment validation and append-only behavior form one property; overpayment prevention is separate because it is the financial safety invariant.
- Policy validation and the singleton default form one property; snapshot isolation and charge calculation are separate.
- Cancellation and no-show effects share one property because both use the late-charge model and release inventory.
- Date and Room modifications share one repricing property; extension, early check-out, payment preservation, and confirmation remain distinct.
- Audit completeness and safe metadata are consolidated across Room, Guest, Booking, note, Payment, policy, and status actions. Migration preservation, real database concurrency, audit rollback, Phase 1 regression, and browser behavior remain integration or smoke tests because they require real infrastructure.
- Requirements 4.7 and 8.7 were combined into the price-change snapshot-isolation property. Requirement 12.1 was combined with the preference-validation property. Requirement 8.9 and the food non-billing checks are schema inspections rather than property tests.

### Property 1: Phase 2 authorization matches the role matrix

*For any* Phase 2 route, HTTP method, role, and session state, access shall be granted only to an authenticated Admin for configuration routes, to authenticated Admin or Staff for operational routes, and to no anonymous or restricted session; denied requests shall execute no handler or mutation.

**Validates: Requirements 2.1, 2.2, 2.4, 2.5, 11.11**

### Property 2: CSRF failure prevents every Phase 2 state change

*For any* registered state-changing Phase 2 route and any missing, malformed, foreign-session, or mismatched CSRF_Token, the request shall return HTTP 403 before validation, service invocation, or persistent mutation.

**Validates: Requirements 2.3, 11.11**

### Property 3: Invalid allowlisted input is atomic

*For any* Phase 2 form payload containing invalid types, missing fields, excessive lengths, invalid dates or amounts, unknown fields, or disallowed enum values, the request shall return HTTP 400 and leave all persistent state unchanged.

**Validates: Requirements 2.6, 11.11**

### Property 4: User-controlled text is rendered only as escaped text

*For any* Guest, Room, preference, food-note, or other user-controlled string containing HTML or script metacharacters, every Phase 2 template shall emit escaped text and no executable markup.

**Validates: Requirements 2.7, 5.6, 12.4**

### Property 5: Request values remain bound query data

*For any* search or filter string containing SQL metacharacters, repository execution shall use bound parameters and return the same literal matching semantics as a non-SQL search string.

**Validates: Requirements 2.7, 5.3**

### Property 6: Form state and observable failures exclude sensitive values

*For any* valid or invalid Phase 2 submission, safe non-payment and non-note values shall be preserved after an error, while passwords, session identifiers, CSRF tokens, Guest_Preference text, Food_Order_Note text, and payment-card data shall be absent from logs and error responses.

**Validates: Requirements 2.9, 2.10**

### Property 7: Room writes preserve identity, uniqueness, capacity, and lifecycle rules

*For any* existing Room collection and submitted Room change, accepted writes shall preserve the Room identifier and history, enforce case-insensitive room-number uniqueness and capacity bounds, reject capacity below current occupants, reject deactivation with future inventory occupancy, and keep inactive Rooms out of new-sale operations.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.6, 3.7**

### Property 8: Price overrides are valid, non-overlapping, and date-specific

*For any* base rate and collection of Room_Price_Override ranges and rates, only valid non-overlapping ranges shall be accepted, and the price for a Night `d` shall be the override rate exactly when `start_date <= d < end_date`, otherwise the base rate.

**Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.5**

### Property 9: Price-rule changes do not rewrite existing snapshots

*For any* existing Booking_Night_Rate snapshots and any base-rate or Room_Price_Override change, existing snapshots and accommodation totals shall remain unchanged until an explicitly approved Booking modification reprices them.

**Validates: Requirements 4.6, 4.7, 8.7**

### Property 10: Guest writes and searches preserve validation and history semantics

*For any* Guest fields, search text, active status, and Booking history, accepted Guests shall satisfy all field and email rules, search shall match only the documented fields, inactive Guests shall be excluded from new Bookings, and referenced Guests shall retain their history.

**Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.8**

### Property 11: Preferences are valid and owned by their Guest

*For any* Guest_Preference create, edit, or remove operation, accepted category and detail values shall satisfy the allowlist and length bounds, remain associated with the selected Guest, and preserve other Guests' preferences.

**Validates: Requirements 5.5, 12.1**

### Property 12: Availability uses half-open dates, current inventory statuses, and capacity

*For any* Room collection, Booking intervals and statuses, requested Stay_Interval, and occupant count, an available Room shall be active, have sufficient capacity, and have no `confirmed` or `checked_in` Booking satisfying `existing.arrival_date < requested.departure_date AND existing.departure_date > requested.arrival_date`; adjacent intervals shall not conflict.

**Validates: Requirements 6.1, 6.4, 6.11**

### Property 13: Booking inputs enforce date and occupancy boundaries

*For any* arrival date, departure date, adult count, child count, and Room capacity, a Booking shall be accepted only when departure is after arrival, the stay is at most 366 Nights, at least one adult is present, counts are non-negative, and total occupants do not exceed capacity.

**Validates: Requirements 6.2, 6.3, 6.8**

### Property 14: Advance and walk-in creation are atomic and complete

*For any* valid Advance_Booking or Walk_In_Booking input, exactly one Booking shall be created with a unique reference, the correct status and timestamps, one rate snapshot per Night, the selected policy snapshot, and no required Payment; a walk-in shall be `checked_in` with the Business_Date as arrival, and any failure shall create no partial rows.

**Validates: Requirements 6.5, 6.6, 6.7, 6.12**

### Property 15: An inventory conflict changes no Booking state

*For any* create or modification that conflicts with an inventory-occupying Booking under the half-open overlap predicate, the request shall return HTTP 409 and leave all Booking, snapshot, policy-snapshot, and audit state unchanged.

**Validates: Requirements 6.9**

### Property 16: Check-in succeeds only for an eligible confirmed stay

*For any* Booking, Room status, and Business_Date, check-in shall succeed only when the Booking is `confirmed`, the Room is active, and `arrival_date <= Business_Date < departure_date`; every other case shall return HTTP 409 and preserve the Booking.

**Validates: Requirements 7.1, 7.2**

### Property 17: Check-out terminates an active stay without erasing balances

*For any* `checked_in` Booking and Business_Date equal to its scheduled departure date, normal check-out shall set `checked_out`, record the timestamp, release inventory, and preserve the accommodation total, Payments, Outstanding_Balance, and Overpayment_Amount; every other status or departure date shall reject normal check-out without mutation.

**Validates: Requirements 7.3, 7.4, 7.5**

### Property 18: No-show and terminal transitions preserve their defined boundaries

*For any* Booking and requested no-show or stay transition, no-show shall be allowed only for a `confirmed` Booking on or after arrival and shall assess the late charge, while `checked_out`, `cancelled`, and `no_show` shall reject every stay-state transition.

**Validates: Requirements 7.6, 7.7, 7.8**

### Property 19: Night snapshots determine the accommodation total

*For any* valid Stay_Interval and Room price rules, the system shall create exactly one snapshot for each date in the half-open interval, store the single property currency, and set the accommodation total to the exact sum of those snapshots.

**Validates: Requirements 8.1, 8.2, 8.3, 8.4**

### Property 20: Money arithmetic is exact and percentage rounding is half up

*For any* valid decimal amounts and percentage basis points, parsing and formatting shall round-trip through integer minor units, all arithmetic and comparisons shall match an integer model, and percentage charges shall round half up to one minor unit without binary floating-point operations.

**Validates: Requirements 8.5, 8.6**

### Property 21: Extension preserves existing Nights and prices only additions

*For any* `confirmed` or `checked_in` Booking and valid later departure date, an approved extension shall preserve every existing Night snapshot, append exactly one snapshot for each added date using approval-time prices, recheck the resulting interval for availability, and retain all Payments.

**Validates: Requirements 8.8, 11.4**

### Property 22: Manually recorded Payments are positive, allowed-method, append-only records

*For any* Payment submission, an accepted Payment shall represent money already received outside the application, be manually recorded by an authenticated Admin or Staff user, have a positive amount no greater than the locked Outstanding_Balance, use a supported Payment_Method, match the Booking currency, carry an optional non-card reference within the length limit, and use a server timestamp and receiving Staff_Account; `card_recorded` shall mean an offline card receipt and `bank_transfer` shall mean an externally received transfer; no operation shall initiate, process, verify, or collect an online payment, ask for card details, create a payment link, gateway webhook, online payment status, or automatic refund, or edit or delete an existing Payment.

**Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.7, 9.8, 9.9, 9.11, 9.12**

### Property 23: Committed Payments never exceed the balance available at insertion

*For any* Booking balance and sequence of non-concurrent Payment requests, every accepted amount shall be no greater than the balance immediately before insertion, and every excessive amount shall return HTTP 409 with all prior Payments unchanged.

**Validates: Requirements 9.5**

### Property 24: Cancellation policies are valid and have one active default

*For any* policy operation sequence, accepted policies shall satisfy name, cutoff, type, and type-specific value rules, and exactly one active policy shall be the default after each successful operation.

**Validates: Requirements 10.1, 10.2, 10.3**

### Property 25: Policy snapshots and charge calculations are isolated and deterministic

*For any* Booking policy snapshot, later policy changes shall leave the snapshot unchanged; cutoff classification shall use `Business_Date <= arrival_date - cutoff_days`; and the assessed charge shall equal the capped before-cutoff zero, fixed, or half-up percentage rule.

**Validates: Requirements 10.4, 10.5, 10.6, 10.11**

### Property 26: Cancellation and no-show preserve money and release inventory

*For any* eligible confirmed Booking and Payment history, the confirmation preview and committed operation shall use the same charge and resulting balances, set the correct terminal status and timestamp, release inventory, preserve every Payment, and display any Overpayment_Amount for manual settlement without creating a refund.

**Validates: Requirements 10.7, 10.8, 10.9, 10.10**

### Property 27: Modification admission follows the state and date matrix

*For any* Booking status and requested date, Room, extension, or early-check-out operation, only the documented status/action pairs shall be accepted, date changes shall begin on or after Business_Date, and invalid requests shall leave the Booking unchanged.

**Validates: Requirements 11.1, 11.6**

### Property 28: Approved modifications recheck inventory and reprice the defined Nights

*For any* valid date or Room modification, the complete new interval shall be availability-checked and repriced using approval-time target-Room rules; for early check-out where `arrival_date < Business_Date < departure_date`, the Business_Date shall become the departure and only Nights before it shall remain and determine the new total.

**Validates: Requirements 11.2, 11.3, 11.5**

### Property 29: Modifications preserve Payments and require informed confirmation

*For any* modification and Payment history, a review request shall perform no mutation, a total-changing request shall require explicit confirmation, every Payment shall remain unchanged, and the resulting balance projection shall equal the exact difference between the new Effective_Charge and the payment total.

**Validates: Requirements 11.8, 11.9**

### Property 30: Food notes obey stay and lifecycle boundaries without billing

*For any* Food_Order_Note operation, note text and optional service date shall satisfy the length and Stay_Interval rules, writes shall be allowed only for `confirmed` or `checked_in` Bookings, terminal Bookings shall preserve existing notes, and no note operation shall create a monetary field, charge, or Payment allocation.

**Validates: Requirements 12.2, 12.3, 12.5, 12.6**

### Property 31: Phase 2 audit events are complete, transactional, and secret-safe

*For any* covered Phase 2 mutation and outcome, the audit record shall contain the actor, source IP, server timestamp stored as a UTC instant, action, outcome, and only allowlisted identifiers, field names, dates, and Booking statuses; it shall exclude guest contact values, note text, Payment amounts, methods, references, card data, and raw bodies, and a failed audit insert shall roll back the associated mutation.

**Validates: Requirements 7.9, 9.10, 10.12, 11.10, 12.7, 13.2, 13.3, 13.4, 13.5, 13.6, 13.8**

## Error Handling

### Validation and Conflict Responses

| Condition | HTTP result and side effect |
| --- | --- |
| Malformed UUID, date, amount, field type, unknown field, or field length | HTTP 400 with field-level errors; no transaction writes |
| Anonymous protected request | Existing login redirect without protected content |
| Staff request to a Phase 2 administration route | Existing HTTP 403 behavior; no handler invocation |
| Missing or invalid CSRF_Token on a registered POST | Existing HTTP 403 page; no controller or mutation |
| Room, Guest, Booking, policy, or note not found | HTTP 404 generic page without record-content disclosure |
| Duplicate room number | HTTP 409; existing Room unchanged |
| Overlapping price override | HTTP 409; existing overrides unchanged |
| Room capacity below existing occupants or future deactivation conflict | HTTP 409 with the conflicting Booking_Reference where applicable |
| Inactive Guest or Room used for a new operation | HTTP 409; no Booking created |
| Availability or Room-capacity conflict | HTTP 409; no Booking or snapshot created |
| Invalid status transition or check-in outside the Stay_Interval | HTTP 409; Booking unchanged |
| Payment above Outstanding_Balance or no outstanding balance | HTTP 409; Payments unchanged |
| Deactivation of the only active default cancellation policy | HTTP 409; policy remains active and default |
| Food note service date outside the Stay_Interval | HTTP 400; no note created |
| Note write for a terminal Booking | HTTP 409; existing notes preserved |
| Deadlock or lock-wait failure after one fresh retry | HTTP 409; no committed mutation |
| Audit persistence failure | Roll back the business transaction and render the safe generic error |
| Unexpected production error | Existing HTTP 500 page without stack, SQL, environment, notes, or secrets |

Validation errors preserve safe non-payment and non-note values. Passwords, payment references, preference details, and food-note text are not copied into redirect URLs, error logs, or audit metadata. Review steps perform calculations only and never reserve inventory until the confirmed command succeeds.

### Transaction Failure Rules

- A conflict discovered after locking causes a full rollback, including snapshot rows and Audit_Events.
- A walk-in rolls back both Booking creation and check-in if either part fails.
- A modification rolls back the Booking, snapshot replacement, status changes, and audit together.
- A cancellation rolls back status, assessed charge, timestamp, inventory release, and audit together.
- A Payment rolls back its insert and audit if either fails.
- The balance is derived from committed rows, so rollback cannot leave a cached counter behind.
- A successful response is sent only after commit.

### Rollback and Data Preservation

Application rollback disables Phase 2 routes and navigation and restores the previous compiled release. Database rollback is an operator procedure, not an automatic `down` migration. It requires a restorable backup, confirmation that Phase 2 records can be discarded, and manual removal of Phase 2 tables in reverse dependency order. The procedure never alters or drops the six Phase 1 tables.

## Testing Strategy

### Test Layers

| Layer | Phase 2 coverage |
| --- | --- |
| Unit tests | Exact money, strict dates, server-clock sourcing and `Asia/Kolkata` midnight boundaries, overlap predicates, policy charge calculations, DTO allowlists, state-transition matrix, navigation additions, and audit sanitization |
| Property tests | Properties 1 through 31 using `fast-check`, at least 100 generated cases per property, with in-memory fakes for pure services and injected repositories for service logic |
| MySQL integration tests | Additive migration preservation, unique constraints, Room-lock inventory serialization, Payment serialization, policy default transaction, audit rollback, and snapshot persistence |
| HTTP integration tests | Every route's permission and CSRF behavior, safe 400/403/404/409 responses, form preservation, review/confirm flows, and escaped rendering |
| Browser tests | Both roles, Admin-only configuration, responsive 320/1280 layouts, keyboard and visible focus, 44-pixel targets, advance booking, walk-in, stay transitions, payments, cancellation, modifications, and notes |
| Regression tests | Existing Phase 1 authentication, session, role, CSRF, rate-limit, staff, audit, and layout behavior |
| Delivery smoke tests | Build, single-run test commands, dependency and route inventory, excluded capabilities, migration registration, and no HTTP auto-migration |

### Property Test Rules

- Use the existing `fast-check` dependency; do not implement a generator framework.
- Run at least 100 cases per property and use an injected fake server clock or an explicit server current instant where dates matter; never use a browser- or request-supplied current date.
- Include `Asia/Kolkata` midnight boundaries, including the UTC instants immediately before and at `18:30:00.000Z`, while verifying that persisted timestamps remain UTC `DATETIME(3)` instants.
- Tag each test with `Feature: room-booking-phase-2, Property N: <property title>`.
- Implement each correctness property with one property-based test. Related acceptance criteria may share the consolidated property exactly as written above.
- Generators include boundary dates, adjacent intervals, every Booking_Status, active and inactive Rooms and Guests, zero and maximum rates, half-minor rounding cases, Unicode and markup text, SQL metacharacters, malformed UUIDs, overpayment attempts, and arbitrary safe and unsafe audit metadata keys.
- Pure service properties use in-memory repository fakes. Real constraints, locks, transactions, cookies, and rendering are covered by focused integration tests instead of pretending infrastructure is pure.

### Required Integration Scenarios

1. **Empty migration**: Apply Phase 1 then Phase 2 and verify all sixteen tables, Phase 2 indexes, and the two seed-row groups.
2. **Populated Phase 1 migration**: Seed representative staff, session, login-attempt, rate-limit, audit, and bootstrap rows; snapshot them; apply Phase 2; verify every value is unchanged.
3. **Concurrent advance bookings**: Start two transactions against one Room and overlapping dates with a barrier before the overlap check. Exactly one commits and the other returns HTTP 409.
4. **Concurrent modifications**: Race a booking creation against a date extension for the same Room. The committed inventory still has no overlapping `confirmed` or `checked_in` pair.
5. **Concurrent payments**: Submit two amounts that fit individually but not together. One commits and the other returns HTTP 409.
6. **Audit rollback**: Force an audit insert failure inside each representative Room, Booking, cancellation, and Payment transaction and verify business writes roll back.
7. **Adjacent stays**: Create a departure/arrival pair on the same date and verify both remain valid.
8. **Price isolation**: Change base rates and overrides after booking, then verify snapshots and totals until an approved modification.
9. **Payment preservation**: Reduce a total through cancellation or modification and verify Payments are unchanged and Overpayment_Amount is exact.
10. **Phase 1 regression**: Run the complete existing test suite and compare all Phase 1 table definitions and representative rows.

### Requirement Verification Matrix

| Verification area | Representative checks |
| --- | --- |
| Preservation | Migration statement scan, Phase 1 schema comparison, populated-row fixture, rollback review |
| Security | Role matrix, admin-path denial, CSRF, DTO allowlists, escaping, bound searches, log and audit redaction |
| Rooms and pricing | Unique room numbers, capacity, activation, override ranges and precedence, snapshot isolation |
| Guests and notes | Field boundaries, parameterized search, preference ownership, note lifecycle, escaping, non-billing schema |
| Availability and stays | Half-open overlap, adjacent stays, statuses, walk-in atomicity, real inventory concurrency, state transitions |
| Money and payments | Manual staff registration of external receipts, offline method meanings, exact minor units, half-up rounding, snapshot totals, partial payment sequence, overpayment rejection, no online or gateway capability, real payment concurrency |
| Policies and modifications | Policy snapshots, cutoff and charge rules, cancellation/no-show balances, repricing, extension, early check-out, confirmation |
| UI and regression | Both roles, responsive forms, keyboard/focus, primary action, safe errors, existing Phase 1 suite |
| Delivery boundary | No excluded dependencies, tables, routes, navigation, food charges, invoices, exports, or external integrations |