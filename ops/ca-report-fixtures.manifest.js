"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { BACKUPS } = require("./ca-report-fixtures.constants");

function createManifest(config) {
  const run = new Date()
    .toISOString()
    .replace(/[-:.TZ]/g, "")
    .slice(0, 14);
  const marker = `LOAD${run}`;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const manifest = {
    version: 2,
    marker,
    database: config.database.database,
    createdAt: new Date().toISOString(),
    counts: {},
    staffAccountId: "",
    guests: [],
    rooms: [],
    bookings: [],
    payments: [],
    invoices: [],
    counters: {},
  };
  return { run, marker, today, manifest };
}

function finalizeManifest(manifest, counts) {
  manifest.counts = {
    bookings: counts.bookings,
    guests: counts.guests,
    totalRooms: counts.totalRooms,
    roomsCreated: manifest.rooms.length,
    invoices: counts.invoices,
    payments: counts.payments,
    multiplePaymentBookings: counts.multiplePaymentBookings,
    categories: counts.categories,
    paymentMethods: counts.paymentMethods,
  };
}

function writeManifest(manifest) {
  fs.mkdirSync(BACKUPS, { recursive: true });
  const manifestPath = path.join(BACKUPS, `realistic-fixtures-${manifest.marker}.json`);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), { mode: 0o600 });
  return manifestPath;
}

module.exports = { createManifest, finalizeManifest, writeManifest };
