"use strict";

const { BOOKING_COUNT, GUEST_COUNT, METHODS, TARGET_ROOM_COUNT } = require("./ca-report-fixtures.constants");
const { createBookingPlan } = require("./ca-report-fixtures.booking-plan");
const { insertGuests } = require("./ca-report-fixtures.guests");
const { createInvoiceCounter } = require("./ca-report-fixtures.invoice-counters");
const { insertInvoice } = require("./ca-report-fixtures.invoices");
const { createManifest, finalizeManifest, writeManifest } = require("./ca-report-fixtures.manifest");
const { insertPayments } = require("./ca-report-fixtures.payments");
const { seedRooms } = require("./ca-report-fixtures.rooms");
const { money } = require("./ca-report-fixtures.values");

async function insertBooking(runner, plan) {
  await runner.query(
    `INSERT INTO bookings
      (id, booking_reference, guest_id, room_id, arrival_date, departure_date, adult_count, child_count, status,
       currency_code, accommodation_total, agreed_nightly_rate, cancellation_policy_id, cancellation_policy_name,
       cancellation_cutoff_days, cancellation_charge_type, cancellation_charge_value, assessed_cancellation_charge,
       tax_rule, booked_at, checked_in_at, checked_out_at, cancelled_at, no_show_at,
       created_by_staff_account_id, updated_by_staff_account_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'Standard cancellation', 2, 'fixed', '750.00', ?, ?, ?, ?,
             ?, ?, ?, ?, ?, ?, ?, ?)`,
    plan.bookingParameters,
  );
  for (const night of plan.nights) {
    await runner.query("INSERT INTO booking_nightly_rates (booking_id, stay_date, nightly_rate) VALUES (?, ?, ?)", [
      plan.bookingId,
      night,
      money(plan.nightlyNet),
    ]);
  }
}

async function verifyFixtures(runner, manifest, invoiceCount) {
  const [verified] = await runner.query(
    "SELECT COUNT(*) AS n FROM bookings WHERE id IN (" + manifest.bookings.map(() => "?").join(",") + ")",
    manifest.bookings,
  );
  const roomTotal = await runner.query("SELECT COUNT(*) AS n FROM rooms");
  const totalRooms = Number(roomTotal[0].n);
  if (Number(verified.n) !== BOOKING_COUNT || invoiceCount !== 450 || totalRooms !== TARGET_ROOM_COUNT) {
    throw new Error("Fixture verification failed; all changes were rolled back.");
  }
  return totalRooms;
}

async function seed(db, config) {
  const { run, marker, today, manifest } = createManifest(config);
  const runner = db.createQueryRunner();
  await runner.connect();
  await runner.startTransaction("SERIALIZABLE");
  try {
    const staff = await runner.query(
      "SELECT id FROM staff_accounts WHERE is_active = 1 " +
        "ORDER BY (role = 'Admin') DESC, created_at, id LIMIT 1 FOR UPDATE",
    );
    if (!staff[0]) throw new Error("An active staff account is required.");
    manifest.staffAccountId = staff[0].id;

    const settingsRows = await runner.query("SELECT * FROM property_settings WHERE id = 1");
    if (!settingsRows[0]) throw new Error("Property settings are missing.");
    const settings = settingsRows[0];
    const currency = settings.currency_code || "INR";
    const sac = settings.accommodation_sac_code || "996311";

    const oldFixtures = await runner.query("SELECT COUNT(*) AS n FROM guests WHERE email LIKE '%@loadtest.invalid'");
    if (Number(oldFixtures[0].n) > 0) {
      throw new Error("Existing realistic load fixtures were found. Clean them first.");
    }

    const rooms = await seedRooms(runner, manifest);
    const guests = await insertGuests(runner, run, manifest);
    const invoiceCounter = createInvoiceCounter(runner);
    const categoryCounts = {};
    const methodCounts = Object.fromEntries(METHODS.map((method) => [method, 0]));
    let invoiceCount = 0;
    let paymentCount = 0;
    let multiplePaymentBookings = 0;

    for (let index = 0; index < BOOKING_COUNT; index += 1) {
      const plan = createBookingPlan(index, today, guests, rooms, currency, manifest.staffAccountId);
      categoryCounts[plan.stay.category] = (categoryCounts[plan.stay.category] || 0) + 1;
      await insertBooking(runner, plan);
      const paymentRows = await insertPayments(runner, plan, marker, manifest, methodCounts);
      if (paymentRows.length > 1) multiplePaymentBookings += 1;
      paymentCount += paymentRows.length;
      if (plan.invoiceDate !== null) {
        await insertInvoice(runner, plan, paymentRows, settings, sac, invoiceCounter.reserve, manifest);
        invoiceCount += 1;
      }
      manifest.bookings.push(plan.bookingId);
    }

    await invoiceCounter.finalize(manifest);
    const totalRooms = await verifyFixtures(runner, manifest, invoiceCount);
    finalizeManifest(manifest, {
      bookings: BOOKING_COUNT,
      guests: GUEST_COUNT,
      totalRooms,
      invoices: invoiceCount,
      payments: paymentCount,
      multiplePaymentBookings,
      categories: categoryCounts,
      paymentMethods: methodCounts,
    });
    await runner.commitTransaction();
    const manifestPath = writeManifest(manifest);
    return { manifestPath, manifest };
  } catch (error) {
    await runner.rollbackTransaction();
    throw error;
  } finally {
    await runner.release();
  }
}

module.exports = { seed };
