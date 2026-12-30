"use strict";

const { TARGET_ROOM_COUNT } = require("./ca-report-fixtures.constants");

const pad = (value, width) => String(value).padStart(width, "0");
const money = (minor) => `${Math.floor(minor / 100)}.${pad(minor % 100, 2)}`;
const taxFor = (net, rate) => Math.floor((net * rate + 5000) / 10000);

function dateAt(offset, base = new Date()) {
  const value = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()));
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
}
function addDays(date, count) {
  return dateAt(count, new Date(`${date}T00:00:00.000Z`));
}
function dateTime(date, hour = 6) {
  return new Date(`${date}T${pad(hour, 2)}:00:00.000Z`);
}
function financialYear(date) {
  const year = Number(date.slice(0, 4));
  const start = Number(date.slice(5, 7)) >= 4 ? year : year - 1;
  return `${start}-${String(start + 1).slice(-2)}`;
}
function invoiceNumber(fy, sequence) {
  return `INV/${fy.slice(2)}/${pad(sequence, 6)}`;
}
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
    const arrival = addDays(today, -400 + cycle * 12 + (roomIndex % 2));
    return {
      category: "past",
      status: "checked_out",
      roomIndex,
      arrival,
      departure: addDays(arrival, 2 + (index % 4)),
    };
  }
  if (index < 260) {
    const arrival = addDays(today, -1);
    return { category: "today", status: "checked_in", roomIndex, arrival, departure: addDays(today, 2 + (index % 2)) };
  }
  if (index < 460) {
    const cycle = Math.floor((index - 260) / TARGET_ROOM_COUNT);
    const arrival = addDays(today, 5 + cycle * 7);
    return {
      category: "upcoming",
      status: "confirmed",
      roomIndex,
      arrival,
      departure: addDays(arrival, 2 + (index % 4)),
    };
  }
  if (index < 480) {
    const arrival = addDays(today, -240 + (index - 460) * 6);
    return { category: "cancelled", status: "cancelled", roomIndex, arrival, departure: addDays(arrival, 3) };
  }
  const arrival = addDays(today, -120 + (index - 480) * 5);
  return { category: "no_show", status: "no_show", roomIndex, arrival, departure: addDays(arrival, 2) };
}
function invoiceDateFor(index, stay, today) {
  if (stay.category === "past") return addDays(stay.arrival, -5 - (index % 12));
  if (stay.category === "today") return today;
  if (stay.category === "upcoming") return index % 4 === 0 ? today : addDays(stay.arrival, -12);
  return addDays(stay.arrival, stay.category === "cancelled" ? -2 : 1);
}
function paymentSplits(index, total) {
  switch (index % 5) {
    case 0:
      return [];
    case 1:
      return [total];
    case 2:
      return [Math.floor(total * 0.3), Math.floor(total * 0.3)];
    case 3: {
      const first = Math.floor(total * 0.2);
      const second = Math.floor(total * 0.3);
      return [first, second, total - first - second];
    }
    default: {
      const first = Math.floor(total * 0.1);
      const second = Math.floor(total * 0.2);
      const third = Math.floor(total * 0.3);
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

module.exports = {
  pad,
  money,
  taxFor,
  dateAt,
  addDays,
  dateTime,
  financialYear,
  invoiceNumber,
  alphaCode,
  bookingReference,
  stayFor,
  invoiceDateFor,
  paymentSplits,
  paymentReference,
};
