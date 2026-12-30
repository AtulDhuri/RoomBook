"use strict";

const { randomUUID } = require("node:crypto");
const {
  addDays,
  bookingReference,
  dateTime,
  invoiceDateFor,
  money,
  stayFor,
  taxFor,
} = require("./ca-report-fixtures.values");

function createBookingPlan(index, today, guests, rooms, currency, staffAccountId) {
  const ordinal = index + 1;
  const stay = stayFor(index, today);
  const guest = guests[index % guests.length];
  const room = rooms[stay.roomIndex];
  const bookingId = randomUUID();
  const reference = bookingReference(stay.arrival, ordinal);
  const nights = [];
  for (let day = stay.arrival; day < stay.departure; day = addDays(day, 1)) nights.push(day);
  const rate = [500, 1200, 1800][index % 3];
  const nightlyNet = (1800 + (index % 12) * 325) * 100;
  const nightlyTax = taxFor(nightlyNet, rate);
  const netTotal = nightlyNet * nights.length;
  const taxTotal = nightlyTax * nights.length;
  const grossTotal = netTotal + taxTotal;
  const closed = stay.status === "cancelled" || stay.status === "no_show";
  const assessedCharge = closed ? (750 + (index % 5) * 300) * 100 : null;
  const effectiveTotal = closed ? assessedCharge : grossTotal;
  const taxRule = JSON.stringify({ mode: "added", name: "GST", rate, freeUpTo: 0, highAbove: 0, highRate: rate });
  const invoiceDate = index % 10 === 0 ? null : invoiceDateFor(index, stay, today);
  const bookedDate = addDays(stay.arrival, -20 - (index % 40));
  const bookedAt = dateTime(bookedDate, 5 + (index % 10));
  const now = new Date();
  const checkedInAt = ["checked_in", "checked_out"].includes(stay.status) ? dateTime(stay.arrival, 8) : null;
  const checkedOutAt = stay.status === "checked_out" ? dateTime(stay.departure, 5) : null;
  const cancelledAt = stay.status === "cancelled" ? dateTime(addDays(stay.arrival, -2), 7) : null;
  const noShowAt = stay.status === "no_show" ? dateTime(stay.arrival, 12) : null;
  return {
    index,
    ordinal,
    stay,
    guest,
    room,
    bookingId,
    reference,
    nights,
    rate,
    nightlyNet,
    nightlyTax,
    netTotal,
    taxTotal,
    closed,
    effectiveTotal,
    invoiceDate,
    currency,
    staffAccountId,
    bookingParameters: [
      bookingId,
      reference,
      guest.id,
      room.id,
      stay.arrival,
      stay.departure,
      1 + (index % 3),
      index % 2,
      stay.status,
      currency,
      money(grossTotal),
      assessedCharge === null ? null : money(assessedCharge),
      taxRule,
      bookedAt,
      checkedInAt,
      checkedOutAt,
      cancelledAt,
      noShowAt,
      staffAccountId,
      staffAccountId,
      bookedAt,
      now,
    ],
  };
}

module.exports = { createBookingPlan };
