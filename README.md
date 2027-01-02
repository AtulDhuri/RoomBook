# Room Booking and Guest Management

Phase 1 is one server-rendered NestJS TypeScript application using the Express adapter, Handlebars, Bootstrap 5, and vanilla JavaScript. It runs directly on Node.js and does not require Docker or a separate frontend application.

## Application Commands

| Command                    | Purpose                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------ |
| `npm run build`            | Compile the TypeScript application and copy view and static-asset directories into `dist`. |
| `npm start`                | Run the compiled application directly with `node dist/main.js`.                            |
| `npm test -- --runInBand`  | Run the Jest suite once, serially, and exit.                                               |
| `npm run test:browser`     | Run the Playwright Chromium suite once and exit.                                           |
| `npm run migration:show`   | Build and show pending and executed TypeORM migrations.                                    |
| `npm run migration:run`    | Build and apply pending TypeORM migrations.                                                |
| `npm run migration:revert` | Build and revert the most recently applied TypeORM migration.                              |
| `npm run bootstrap:admin`  | Build and run the one-time initial Administrator bootstrap command.                        |

The migration and bootstrap commands use the shared data source and bootstrap CLI modules added by their scheduled Phase 1 tasks. They do not run automatically when the HTTP application starts.

The required package scripts are `"test": "jest"` and `"test:browser": "playwright test"`. Playwright is scoped to `test/browser`, so its single-execution command does not discover Jest specs.



----------SELECT-------CHECK DATA

SELECT 'guests' AS table_name, COUNT(*) AS total_rows FROM guests
UNION ALL SELECT 'guest_preferences', COUNT(*) FROM guest_preferences
UNION ALL SELECT 'bookings', COUNT(*) FROM bookings
UNION ALL SELECT 'booking_nightly_rates', COUNT(*) FROM booking_nightly_rates
UNION ALL SELECT 'booking_food_notes', COUNT(*) FROM booking_food_notes
UNION ALL SELECT 'payments', COUNT(*) FROM payments
UNION ALL SELECT 'issued_invoices', COUNT(*) FROM issued_invoices
UNION ALL SELECT 'invoice_bookings', COUNT(*) FROM invoice_bookings
UNION ALL SELECT 'invoice_fy_counters', COUNT(*) FROM invoice_fy_counters
UNION ALL SELECT 'staff_accounts (keep)', COUNT(*) FROM staff_accounts
UNION ALL SELECT 'rooms (keep)', COUNT(*) FROM rooms
UNION ALL SELECT 'room_price_overrides (keep)', COUNT(*) FROM room_price_overrides
UNION ALL SELECT 'property_settings (keep)', COUNT(*) FROM property_settings
UNION ALL SELECT 'cancellation_policies (keep)', COUNT(*) FROM cancellation_policies;


---DELETE DATA-------------------START TRANSACTION;
DELETE FROM invoice_bookings;
DELETE FROM issued_invoices;
DELETE FROM invoice_fy_counters;   -- invoice numbering restarts at 000001
DELETE FROM payments;
DELETE FROM booking_food_notes;
DELETE FROM booking_nightly_rates;
DELETE FROM bookings;
DELETE FROM guest_preferences;
DELETE FROM guests;
COMMIT;
