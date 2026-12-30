"use strict";

const { randomUUID } = require("node:crypto");
const { FIRST_NAMES, GUEST_COUNT, LAST_NAMES } = require("./ca-report-fixtures.constants");

function guestFor(index, run) {
  const firstName = FIRST_NAMES[index % FIRST_NAMES.length];
  const lastName = LAST_NAMES[Math.floor(index / FIRST_NAMES.length) % LAST_NAMES.length];
  return {
    id: randomUUID(),
    fullName: `${firstName} ${lastName}`,
    phone: String(9100000000 + index),
    email: `${firstName.toLowerCase()}.${lastName.toLowerCase()}.${run}.${index + 1}@loadtest.invalid`,
    address:
      `${12 + (index % 180)}, ` +
      `${["MG Road", "Park Street", "Lake View Road", "Station Road", "Civil Lines"][index % 5]}, ` +
      `${["Bengaluru", "Kolkata", "Pune", "Jaipur", "Kochi", "Delhi"][index % 6]}`,
  };
}

async function insertGuests(runner, run, manifest) {
  const guests = [];
  for (let index = 0; index < GUEST_COUNT; index += 1) {
    const guest = guestFor(index, run);
    const now = new Date();
    await runner.query(
      "INSERT INTO guests (id, full_name, phone, email, address, identity_reference, is_active, created_at, " +
        "updated_at) VALUES (?, ?, ?, ?, ?, NULL, 1, ?, ?)",
      [guest.id, guest.fullName, guest.phone, guest.email, guest.address, now, now],
    );
    guests.push(guest);
    manifest.guests.push(guest.id);
  }
  return guests;
}

module.exports = { guestFor, insertGuests };
