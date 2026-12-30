"use strict";

/**
 * Creates/removes realistic local data for list and CA-report validation.
 * Refuses production and non-loopback databases.
 *
 * Seed:    node ops/ca-report-fixtures.js --seed
 * Cleanup: node ops/ca-report-fixtures.js --cleanup <manifest.json>
 */
require("../dist/config/load-env");

const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { loadValidatedEnvironment } = require("../dist/config/env.validation");
const { createDataSource } = require("../dist/database/data-source");

const BOOKING_COUNT = 500;
const GUEST_COUNT = 250;
const TARGET_ROOM_COUNT = 10;
const BACKUPS = path.resolve(__dirname, "..", "backups");
const METHODS = ["cash", "card_recorded", "bank_transfer", "upi", "other"];
const METHOD_LABELS = {
  cash: "Cash",
  card_recorded: "Card (recorded)",
  bank_transfer: "Bank transfer",
  upi: "UPI",
  other: "Other",
};
const FIRST_NAMES = [
  "Aarav", "Aditi", "Aditya", "Akash", "Amrita", "Ananya", "Anil", "Anjali", "Arjun", "Arpita",
  "Ashok", "Bhavna", "Deepak", "Divya", "Farhan", "Gaurav", "Ishita", "Jatin", "Karan", "Kavita",
  "Manish", "Meera", "Mohan", "Nandini", "Neha", "Nikhil", "Pooja", "Pranav", "Priya", "Rahul",
  "Rajesh", "Rakesh", "Ravi", "Riya", "Rohan", "Sakshi", "Sameer", "Sanjay", "Shreya", "Sneha",
  "Suresh", "Tanvi", "Varun", "Vikram", "Yash", "Zoya", "Kabir", "Leena", "Nitin", "Rekha",
];
const LAST_NAMES = [
  "Agarwal", "Bansal", "Bhat", "Chauhan", "Das", "Desai", "Fernandes", "Gupta", "Iyer", "Jain",
  "Joshi", "Kapoor", "Khan", "Kulkarni", "Kumar", "Mehta", "Menon", "Mishra", "Nair", "Patel",
  "Rao", "Reddy", "Saxena", "Shah", "Sharma", "Singh", "Sinha", "Trivedi", "Verma", "Yadav",
];

function assertSafeTarget(config) {
  const host = config.database.host.trim().toLowerCase();
  const loopback = host === "localhost" || host === "::1" || /^127\./.test(host);
  if (config.nodeEnv === "production" || !loopback) {
    throw new Error("Fixtures may run only against a non-production loopback database.");
  }
}

const pad = (value, width) => String(value).padStart(width, "0");
const money = (minor) => `${Math.floor(minor / 100)}.${pad(minor % 100, 2)}`;
const taxFor = (net, rate) => Math.floor((net * rate + 5000) / 10000);

function dateAt(offset, base = new Date()) {
  const value = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()));
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
}
function addDays(date, count) { return dateAt(count, new Date(`${date}T00:00:00.000Z`)); }
function dateTime(date, hour = 6) { return new Date(`${date}T${pad(hour, 2)}:00:00.000Z`); }
function financialYear(date) {
  const year = Number(date.slice(0, 4));
  const start = Number(date.slice(5, 7)) >= 4 ? year : year - 1;
  return `${start}-${String(start + 1).slice(-2)}`;
}
function invoiceNumber(fy, sequence) { return `INV/${fy.slice(2)}/${pad(sequence, 6)}`; }
function alphaCode(value) {
  let number = value;
  let result = "";
  for (let index = 0; index < 6; index += 1) {
    result = String.fromCharCode(65 + (number % 26)) + result;
    number = Math.floor(number / 26);
  }
  return result;
}
function bookingReference(arrival, ordinal) {
  return `BK-${arrival.replace(/-/g, "")}-${alphaCode(ordinal)}`;
}

function stayFor(index, today) {
  const roomIndex = index % TARGET_ROOM_COUNT;
  if (index < 250) {
    const cycle = Math.floor(index / TARGET_ROOM_COUNT);
    const arrival = addDays(today, -400 + cycle * 12 + roomIndex % 2);
    return { category: "past", status: "checked_out", roomIndex, arrival, departure: addDays(arrival, 2 + index % 4) };
  }
  if (index < 260) {
    const arrival = addDays(today, -1);
    return { category: "today", status: "checked_in", roomIndex, arrival, departure: addDays(today, 2 + index % 2) };
  }
  if (index < 460) {
    const cycle = Math.floor((index - 260) / TARGET_ROOM_COUNT);
    const arrival = addDays(today, 5 + cycle * 7);
    return { category: "upcoming", status: "confirmed", roomIndex, arrival, departure: addDays(arrival, 2 + index % 4) };
  }
  if (index < 480) {
    const arrival = addDays(today, -240 + (index - 460) * 6);
    return { category: "cancelled", status: "cancelled", roomIndex, arrival, departure: addDays(arrival, 3) };
  }
  const arrival = addDays(today, -120 + (index - 480) * 5);
  return { category: "no_show", status: "no_show", roomIndex, arrival, departure: addDays(arrival, 2) };
}
function invoiceDateFor(index, stay, today) {
  if (stay.category === "past") return addDays(stay.arrival, -5 - index % 12);
  if (stay.category === "today") return today;
  if (stay.category === "upcoming") return index % 4 === 0 ? today : addDays(stay.arrival, -12);
  return addDays(stay.arrival, stay.category === "cancelled" ? -2 : 1);
}
function paymentSplits(index, total) {
  switch (index % 5) {
    case 0: return [];
    case 1: return [total];
    case 2: return [Math.floor(total * 0.3), Math.floor(total * 0.3)];
    case 3: {
      const first = Math.floor(total * 0.2); const second = Math.floor(total * 0.3);
      return [first, second, total - first - second];
    }
    default: {
      const first = Math.floor(total * 0.1); const second = Math.floor(total * 0.2); const third = Math.floor(total * 0.3);
      return [first, second, third, total - first - second - third];
    }
  }
}
function paymentReference(method, marker, ordinal, paymentIndex) {
  const suffix = `${marker.slice(-6)}${pad(ordinal, 4)}${paymentIndex + 1}`;
  if (method === "upi") return `UPI-${suffix}`;
  if (method === "bank_transfer") return `UTR${suffix}`;
  if (method === "card_recorded") return `POS-${suffix}`;
  if (method === "cash") return `CASH-${suffix}`;
  return `RCPT-${suffix}`;
}

async function seed(db, config) {
  const run = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
  const marker = `LOAD${run}`;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const manifest = {
    version: 2, marker, database: config.database.database, createdAt: new Date().toISOString(),
    counts: {}, staffAccountId: "", guests: [], rooms: [], bookings: [], payments: [], invoices: [], counters: {},
  };
  const runner = db.createQueryRunner();
  await runner.connect();
  await runner.startTransaction("SERIALIZABLE");
  try {
    const staff = await runner.query("SELECT id FROM staff_accounts WHERE is_active = 1 ORDER BY (role = 'Admin') DESC, created_at, id LIMIT 1 FOR UPDATE");
    if (!staff[0]) throw new Error("An active staff account is required.");
    manifest.staffAccountId = staff[0].id;
    const settingsRows = await runner.query("SELECT * FROM property_settings WHERE id = 1");
    if (!settingsRows[0]) throw new Error("Property settings are missing.");
    const settings = settingsRows[0];
    const currency = settings.currency_code || "INR";
    const sac = settings.accommodation_sac_code || "996311";
    const oldFixtures = await runner.query("SELECT COUNT(*) AS n FROM guests WHERE email LIKE '%@loadtest.invalid'");
    if (Number(oldFixtures[0].n) > 0) throw new Error("Existing realistic load fixtures were found. Clean them first.");

    const roomRows = await runner.query("SELECT id, room_number, room_type, capacity, base_nightly_rate FROM rooms ORDER BY room_number, id FOR UPDATE");
    if (roomRows.length > TARGET_ROOM_COUNT) {
      throw new Error(`The database already has ${roomRows.length} rooms; exactly ${TARGET_ROOM_COUNT} total rooms were requested.`);
    }
    const usedNumbers = new Set(roomRows.map((room) => room.room_number));
    let candidate = 101;
    while (roomRows.length < TARGET_ROOM_COUNT) {
      while (usedNumbers.has(String(candidate))) candidate += 1;
      const room = {
        id: randomUUID(), room_number: String(candidate), room_type: ["Standard", "Deluxe", "Family"][roomRows.length % 3],
        capacity: 2 + roomRows.length % 3, base_nightly_rate: money((1800 + roomRows.length * 275) * 100),
      };
      const now = new Date();
      await runner.query(
        "INSERT INTO rooms (id, room_number, room_type, capacity, base_nightly_rate, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)",
        [room.id, room.room_number, room.room_type, room.capacity, room.base_nightly_rate, now, now],
      );
      roomRows.push(room); manifest.rooms.push(room.id); usedNumbers.add(room.room_number); candidate += 1;
    }

    const guests = [];
    for (let index = 0; index < GUEST_COUNT; index += 1) {
      const id = randomUUID();
      const fullName = `${FIRST_NAMES[index % FIRST_NAMES.length]} ${LAST_NAMES[Math.floor(index / FIRST_NAMES.length) % LAST_NAMES.length]}`;
      const guest = {
        id, fullName, phone: String(9100000000 + index), email: `${FIRST_NAMES[index % FIRST_NAMES.length].toLowerCase()}.${LAST_NAMES[Math.floor(index / FIRST_NAMES.length) % LAST_NAMES.length].toLowerCase()}.${run}.${index + 1}@loadtest.invalid`,
        address: `${12 + index % 180}, ${["MG Road", "Park Street", "Lake View Road", "Station Road", "Civil Lines"][index % 5]}, ${["Bengaluru", "Kolkata", "Pune", "Jaipur", "Kochi", "Delhi"][index % 6]}`,
      };
      const now = new Date();
      await runner.query(
        "INSERT INTO guests (id, full_name, phone, email, address, identity_reference, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, 1, ?, ?)",
        [id, fullName, guest.phone, guest.email, guest.address, now, now],
      );
      guests.push(guest); manifest.guests.push(id);
    }

    const counterState = new Map();
    const reserveSequence = async (fy) => {
      let state = counterState.get(fy);
      if (!state) {
        const counter = await runner.query("SELECT last_sequence, updated_at FROM invoice_fy_counters WHERE financial_year = ? FOR UPDATE", [fy]);
        const maximum = await runner.query("SELECT COALESCE(MAX(sequence_number), 0) AS n FROM issued_invoices WHERE financial_year = ?", [fy]);
        state = {
          existed: Boolean(counter[0]), previousSequence: counter[0] ? Number(counter[0].last_sequence) : 0,
          previousUpdatedAt: counter[0]?.updated_at ? new Date(counter[0].updated_at).toISOString() : null,
          current: Math.max(counter[0] ? Number(counter[0].last_sequence) : 0, Number(maximum[0].n)),
        };
        counterState.set(fy, state);
      }
      state.current += 1; return state.current;
    };

    const categoryCounts = {};
    const methodCounts = Object.fromEntries(METHODS.map((method) => [method, 0]));
    let invoiceCount = 0; let paymentCount = 0; let multiplePaymentBookings = 0;
    for (let index = 0; index < BOOKING_COUNT; index += 1) {
      const ordinal = index + 1;
      const stay = stayFor(index, today);
      const guest = guests[index % guests.length];
      const room = roomRows[stay.roomIndex];
      categoryCounts[stay.category] = (categoryCounts[stay.category] || 0) + 1;
      const bookingId = randomUUID();
      const reference = bookingReference(stay.arrival, ordinal);
      const nights = [];
      for (let day = stay.arrival; day < stay.departure; day = addDays(day, 1)) nights.push(day);
      const rate = [500, 1200, 1800][index % 3];
      const nightlyNet = (1800 + index % 12 * 325) * 100;
      const nightlyTax = taxFor(nightlyNet, rate);
      const netTotal = nightlyNet * nights.length;
      const taxTotal = nightlyTax * nights.length;
      const grossTotal = netTotal + taxTotal;
      const closed = stay.status === "cancelled" || stay.status === "no_show";
      const assessedCharge = closed ? (750 + index % 5 * 300) * 100 : null;
      const effectiveTotal = closed ? assessedCharge : grossTotal;
      const taxRule = JSON.stringify({ mode: "added", name: "GST", rate, freeUpTo: 0, highAbove: 0, highRate: rate });
      const invoiceDate = index % 10 === 0 ? null : invoiceDateFor(index, stay, today);
      const bookedDate = addDays(stay.arrival, -20 - index % 40);
      const bookedAt = dateTime(bookedDate, 5 + index % 10);
      const now = new Date();
      const checkedInAt = ["checked_in", "checked_out"].includes(stay.status) ? dateTime(stay.arrival, 8) : null;
      const checkedOutAt = stay.status === "checked_out" ? dateTime(stay.departure, 5) : null;
      const cancelledAt = stay.status === "cancelled" ? dateTime(addDays(stay.arrival, -2), 7) : null;
      const noShowAt = stay.status === "no_show" ? dateTime(stay.arrival, 12) : null;
      await runner.query(
        `INSERT INTO bookings
          (id, booking_reference, guest_id, room_id, arrival_date, departure_date, adult_count, child_count, status,
           currency_code, accommodation_total, agreed_nightly_rate, cancellation_policy_id, cancellation_policy_name,
           cancellation_cutoff_days, cancellation_charge_type, cancellation_charge_value, assessed_cancellation_charge,
           tax_rule, booked_at, checked_in_at, checked_out_at, cancelled_at, no_show_at,
           created_by_staff_account_id, updated_by_staff_account_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'Standard cancellation', 2, 'fixed', '750.00', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [bookingId, reference, guest.id, room.id, stay.arrival, stay.departure, 1 + index % 3, index % 2, stay.status,
          currency, money(grossTotal), assessedCharge === null ? null : money(assessedCharge), taxRule, bookedAt,
          checkedInAt, checkedOutAt, cancelledAt, noShowAt, manifest.staffAccountId, manifest.staffAccountId, bookedAt, now],
      );
      for (const night of nights) {
        await runner.query("INSERT INTO booking_nightly_rates (booking_id, stay_date, nightly_rate) VALUES (?, ?, ?)", [bookingId, night, money(nightlyNet)]);
      }

      const splits = paymentSplits(index, effectiveTotal);
      if (splits.length > 1) multiplePaymentBookings += 1;
      const paymentRows = [];
      for (let paymentIndex = 0; paymentIndex < splits.length; paymentIndex += 1) {
        const id = randomUUID();
        const anchor = invoiceDate || addDays(stay.arrival, -8);
        const paidAt = dateTime(addDays(anchor, [-3, 1, 8, 18][paymentIndex]), 4 + paymentIndex * 3);
        const method = METHODS[(index + paymentIndex) % METHODS.length];
        const paymentRef = paymentReference(method, marker, ordinal, paymentIndex);
        await runner.query(
          "INSERT INTO payments (id, booking_id, amount, currency_code, method, external_reference, submission_key, paid_at, received_by_staff_account_id, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)",
          [id, bookingId, money(splits[paymentIndex]), currency, method, paymentRef, paidAt, manifest.staffAccountId, paidAt],
        );
        paymentRows.push({ id, paidAt, method, amount: splits[paymentIndex], reference: paymentRef });
        manifest.payments.push(id); paymentCount += 1; methodCounts[method] += 1;
      }

      if (invoiceDate !== null) {
        const invoiceId = randomUUID(); const fy = financialYear(invoiceDate); const sequence = await reserveSequence(fy);
        const number = invoiceNumber(fy, sequence); const issuedAt = dateTime(invoiceDate, 10);
        const invoiceNet = closed ? effectiveTotal : netTotal; const invoiceTax = closed ? 0 : taxTotal; const invoiceGross = effectiveTotal;
        const paidAtIssue = paymentRows.filter((payment) => payment.paidAt <= issuedAt).reduce((sum, payment) => sum + payment.amount, 0);
        const snapshot = {
          hotel: { name: settings.hotel_name || "Hotel", address: settings.hotel_address || "", phone: settings.hotel_phone || "", email: settings.hotel_email || "", gstin: settings.hotel_tax_id || "", billNote: settings.bill_note || "" },
          guest: { name: guest.fullName, phone: guest.phone, email: guest.email, address: guest.address, gstin: "" },
          rooms: [{
            bookingId, bookingReference: reference, roomNumber: room.room_number, roomType: room.room_type || "Room",
            arrivalDate: stay.arrival, departureDate: stay.departure,
            chargeLabel: stay.status === "cancelled" ? "Cancellation charge" : stay.status === "no_show" ? "No-show charge" : "",
            charge: money(invoiceGross),
            nights: closed ? [] : nights.map((night) => ({ stayDate: night, amount: money(nightlyNet), taxable: money(nightlyNet), tax: money(nightlyTax), total: money(nightlyNet + nightlyTax), taxRateBasisPoints: rate })),
          }],
          payments: paymentRows.filter((payment) => payment.paidAt <= issuedAt).map((payment) => ({ paymentId: payment.id, bookingId, paidAt: payment.paidAt.toISOString(), method: METHOD_LABELS[payment.method], amount: money(payment.amount), reference: payment.reference })),
          taxName: closed ? "" : "GST", taxIncluded: false, sac,
          limitations: ["Synthetic local data for report and pagination validation.", "IGST, refunds, and credit notes are not modeled."],
        };
        await runner.query(
          `INSERT INTO issued_invoices
            (id, invoice_number, financial_year, sequence_number, invoice_date, status, issued_at, currency_code,
             taxable_total, cgst_total, sgst_total, igst_total, tax_total, grand_total, paid_at_issue,
             outstanding_at_issue, snapshot, issued_by_staff_account_id)
           VALUES (?, ?, ?, ?, ?, 'issued', ?, ?, ?, ?, ?, '0.00', ?, ?, ?, ?, ?, ?)`,
          [invoiceId, number, fy, sequence, invoiceDate, issuedAt, currency, money(invoiceNet), money(Math.floor(invoiceTax / 2)),
            money(invoiceTax - Math.floor(invoiceTax / 2)), money(invoiceTax), money(invoiceGross), money(paidAtIssue),
            money(Math.max(invoiceGross - paidAtIssue, 0)), JSON.stringify(snapshot), manifest.staffAccountId],
        );
        await runner.query("INSERT INTO invoice_bookings (invoice_id, booking_id, booking_reference) VALUES (?, ?, ?)", [invoiceId, bookingId, reference]);
        manifest.invoices.push(invoiceId); invoiceCount += 1;
      }
      manifest.bookings.push(bookingId);
    }

    for (const [fy, state] of counterState) {
      manifest.counters[fy] = { existed: state.existed, previousSequence: state.previousSequence, previousUpdatedAt: state.previousUpdatedAt, fixtureSequence: state.current };
      await runner.query(
        "INSERT INTO invoice_fy_counters (financial_year, last_sequence, updated_at) VALUES (?, ?, UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE last_sequence = VALUES(last_sequence), updated_at = VALUES(updated_at)",
        [fy, state.current],
      );
    }
    const [verified] = await runner.query("SELECT COUNT(*) AS n FROM bookings WHERE id IN (" + manifest.bookings.map(() => "?").join(",") + ")", manifest.bookings);
    const roomTotal = await runner.query("SELECT COUNT(*) AS n FROM rooms");
    if (Number(verified.n) !== BOOKING_COUNT || invoiceCount !== 450 || Number(roomTotal[0].n) !== TARGET_ROOM_COUNT) {
      throw new Error("Fixture verification failed; all changes were rolled back.");
    }
    manifest.counts = {
      bookings: BOOKING_COUNT, guests: GUEST_COUNT, totalRooms: Number(roomTotal[0].n), roomsCreated: manifest.rooms.length,
      invoices: invoiceCount, payments: paymentCount, multiplePaymentBookings, categories: categoryCounts, paymentMethods: methodCounts,
    };
    await runner.commitTransaction();
    fs.mkdirSync(BACKUPS, { recursive: true });
    const manifestPath = path.join(BACKUPS, `realistic-fixtures-${marker}.json`);
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), { mode: 0o600 });
    return { manifestPath, manifest };
  } catch (error) {
    await runner.rollbackTransaction(); throw error;
  } finally { await runner.release(); }
}

function chunks(values, size = 200) {
  const result = []; for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size)); return result;
}
async function deleteIds(runner, table, column, ids) {
  for (const group of chunks(ids || [])) {
    if (group.length) await runner.query(`DELETE FROM \`${table}\` WHERE \`${column}\` IN (${group.map(() => "?").join(",")})`, group);
  }
}
async function cleanup(db, config, manifestPath) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (manifest.database !== config.database.database || !/^(CAFIX|LOAD)/.test(String(manifest.marker))) throw new Error("The cleanup manifest does not match this database.");
  const runner = db.createQueryRunner(); await runner.connect(); await runner.startTransaction("SERIALIZABLE");
  try {
    await deleteIds(runner, "invoice_bookings", "invoice_id", manifest.invoices);
    await deleteIds(runner, "issued_invoices", "id", manifest.invoices);
    await deleteIds(runner, "payments", "id", manifest.payments);
    await deleteIds(runner, "booking_nightly_rates", "booking_id", manifest.bookings);
    await deleteIds(runner, "bookings", "id", manifest.bookings);
    await deleteIds(runner, "rooms", "id", manifest.rooms);
    await deleteIds(runner, "guests", "id", manifest.guests);
    for (const [fy, state] of Object.entries(manifest.counters || {})) {
      const current = await runner.query("SELECT last_sequence FROM invoice_fy_counters WHERE financial_year = ? FOR UPDATE", [fy]);
      const later = await runner.query("SELECT COUNT(*) AS n FROM issued_invoices WHERE financial_year = ? AND sequence_number > ?", [fy, state.fixtureSequence]);
      if (current[0] && Number(current[0].last_sequence) === state.fixtureSequence && Number(later[0].n) === 0) {
        if (state.existed) await runner.query("UPDATE invoice_fy_counters SET last_sequence = ?, updated_at = ? WHERE financial_year = ?", [state.previousSequence, state.previousUpdatedAt ? new Date(state.previousUpdatedAt) : new Date(), fy]);
        else await runner.query("DELETE FROM invoice_fy_counters WHERE financial_year = ?", [fy]);
      }
    }
    await runner.commitTransaction(); return manifest.counts;
  } catch (error) { await runner.rollbackTransaction(); throw error; }
  finally { await runner.release(); }
}

async function main() {
  const validated = loadValidatedEnvironment(); assertSafeTarget(validated.config);
  const db = createDataSource(validated.config); await db.initialize();
  try {
    if (process.argv[2] === "--seed") {
      const result = await seed(db, validated.config);
      process.stdout.write(`${JSON.stringify({ marker: result.manifest.marker, manifest: path.relative(process.cwd(), result.manifestPath), counts: result.manifest.counts })}\n`); return;
    }
    if (process.argv[2] === "--cleanup" && process.argv[3]) {
      const counts = await cleanup(db, validated.config, path.resolve(process.argv[3]));
      process.stdout.write(`${JSON.stringify({ cleaned: true, counts })}\n`); return;
    }
    throw new Error("Use --seed or --cleanup <manifest.json>.");
  } finally { await db.destroy(); }
}
main().catch((error) => { process.stderr.write(`Fixture operation failed: ${error.message}\n`); process.exitCode = 1; });
