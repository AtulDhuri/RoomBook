# Browser QA report (28 Dec 2026)

## Status after fixes

D1 to D5 are fixed. The defect descriptions below record the behaviour before the fixes.

- **D1** Script requests get a session-expired response; sign-in shows the message and returns to the page asked for.
- **D2** Narrow screens have a Menu button in place of the bottom bar.
- **D3** Lost or failed booking replies warn that the booking may be saved; a retry reports the existing booking reference.
- **D4** The refusal page offers Change password and Sign out. The restriction is unchanged.
- **D5** Escape now works on screens loaded in place.

Verification: before the D5 fix, each of five profiles passed 53 of 56 tests (the 3 failures were D5), WebKit had one further test timing fault, and the screen checks passed 12 of 12. After the D5 fix, the 20 confirmation and high-priority tests passed on all six profiles (120 of 120); the whole suite was not rerun after that change. Unit tests: 204 passed. Integration tests ran before the last script-only changes.

Still open: D6 to D11.

### Desktop-only trial preparation (later round)

This round supersedes the "Still open" line and the counts above.

- Phones now see "Desktop Version Required" (`MOBILE_ACCESS_ENABLED=false`). D6 affects phones only, so users no longer see it. It is not fixed.
- Fixed: D7 (no-show before arrival), D8 (date-filter messages), D9 (overdue check-out extension link), D10 (duplicate HTML IDs) and D11 (small name links).
- Added a possible-duplicate payment warning (same booking, amount and method within 15 minutes).
- Unit and integration tests: 574 passed, 1 skipped (Linux-only), run one file at a time. A parallel run failed 6 concurrency checks, which count open transactions across the whole MySQL server.
- Browser: Chromium, Firefox and tablet passed 75 of 75 each. WebKit passed 74 of 75; the failure was a screenshot timing fault in the test, and the fixed test passed on rerun.

## Setup

The built application ran in production mode over HTTPS (self-signed certificate), with a restricted database account over TLS, on a throwaway MySQL 8.0 server. Your database was not used. Business logic and schema were not changed.

Profiles: Chromium at 1280, 768, 375 and 320 px wide, Firefox desktop, and WebKit as iPhone 13. These are emulations, not physical devices.

## Results

| Suite                                                                      | Passed | Failed |
| -------------------------------------------------------------------------- | ------ | ------ |
| Workflows, administration, interruptions, sessions (46 tests x 6 profiles) | 246    | 30     |
| Every screen: 40 screens x 6 profiles, plus navigation and room picker     | 12     | 0      |
| Mobile menu and balance amounts (4 profiles x 2 checks)                    | 1      | 7      |

The 30 failures are the same 5 tests on each of the 6 profiles (D1 and D5 below). Some first-run failures were timing faults in the new tests; those were fixed and rerun, and are counted by their final result.

No JavaScript errors and no unexpected HTTP 500s. The only 5xx responses were 502s the test injected on purpose. The 400, 401, 403, 404, 409 and 429 responses came from validation and access tests. WebKit logs a Content-Security-Policy message when a screenshot is taken; pages raise none by themselves.

## Defects

### High

**D1. A session that expired gives misleading messages.** [save](qa-browser/expired-save.png), [rooms](qa-browser/expired-room-picker.png)
Saving a form says "This page is old. Reload the page and try again." Reloading goes to sign-in and the typed data is lost. Choosing dates says "Could not load rooms. Check the network". Neither says the user was signed out.

**D2. On phones, most of the admin menu is off screen.** [320 px](qa-browser/menu-mobile-small.png)
At 320 and 375 px, Staff, Rooms, Cancellation policies, Settings, Activity log, Change password and Sign out sit beyond the right edge of the bottom bar. The bar scrolls sideways but nothing shows that. WebKit iPhone hides Rooms onward. At 768 px only Sign out is cut off. Sign out is also in the top bar.

**D3. Retrying after a lost booking reply says nothing was saved.** [screenshot](qa-browser/lost-booking-retry.png)
The first request saved the booking but the reply was lost. The retry says "Room X is no longer free for these dates. Nothing was saved." No duplicate is created, but staff may believe the booking failed and book another room.

**D4. A new staff member can reach a dead end.** [screenshot](qa-browser/first-sign-in-blocked-page.png)
Before the forced password change, opening any other page shows "You cannot use this page" with only "Go home", which leads to the same page. There is no link to change the password or sign out.

### Medium

**D5. Escape does not cancel on review and account confirmation screens.** [booking](qa-browser/escape-edit.png), [staff](qa-browser/escape-staff-confirm.png)
Affects date change, extension and staff account confirmations, which load without a full page refresh. The Cancel buttons advertise Escape. Escape works on cancel, no-show, check-out and room screens.

**D6. Large amounts break mid-number on phones.** [320 px](qa-browser/balance-mobile-small.png)
In the booking balance boxes, INR 45,000.00 and above splits at 320 px, INR 1,25,000.00 and above at 375 px, and INR 12,50,000.00 on iPhone.

**D7. "Mark as no-show" is offered before the arrival date.** [screenshot](qa-browser/mobile-small--no-show.png)
It opens a full error page, "We could not save this", with only "Go home".

### Low

- **D8.** Activity log with From after To shows only "Please check this." ([screenshot](qa-browser/audit-reversed-dates.png))
- **D9.** The overdue check-out screen says an extension is required but has no link to it. ([screenshot](qa-browser/overdue-checkout.png))
- **D10.** Ten form pages have a duplicate HTML ID (heading and form title).
- **D11.** Guest and booking name links are 23 to 24 px high on touch screens.

## Mobile usability

- D2 and D6 above.
- Lists have no paging. After testing, the activity log was about 100,000 px tall on a phone, and bookings about 11,000 px.
- No screen overflows sideways, has unlabelled fields, or has inputs small enough to trigger iOS zoom.

## Observation to decide on

Going Back after a payment and submitting again records a second payment, because the page loads a fresh form. Double clicks and lost replies record one. Consider warning about an identical recent payment.

## Checked and working

Sign-in, lockout message, password rules, forced password change, role access, navigation links, advance, walk-in and multi-room bookings, check-in, partial payments, check-out, bill, date change, extension, cancel, no-show, same-day and ordinary early check-out, food notes, availability, rooms, price overrides, guests, policies, staff, settings and tax, activity log filters, offline submit, lost payment reply, slow server, refresh, sign-out, idle and absolute session expiry.

## Not tested

- Physical phones and tablets, real Safari, Edge, screen readers, and on-screen keyboards.
- The printed or PDF layout of the bill (only that Print is triggered).
- Payments list paging, and behaviour with very large data sets.
- A real database outage during a browser session.
- A real reverse proxy, trusted certificate, or hosted database.
- Visual review was done on selected screenshots, not all of them.
- The older `test/browser/ui.spec.ts` was not run.

## Rerun

```powershell
node test/browser/qa-server.js                 # keep running in one terminal
powershell -File test/browser/qa-run.ps1       # in another
node node_modules/@playwright/test/cli.js test -c test/browser/qa.config.ts qa-mobile qa-csp
```

All screenshots from this run are in `%TEMP%\rb-browser-qa\shots`.
