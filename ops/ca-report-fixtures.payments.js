"use strict";

const { randomUUID } = require("node:crypto");
const { METHODS } = require("./ca-report-fixtures.constants");
const { addDays, dateTime, money, paymentReference, paymentSplits } = require("./ca-report-fixtures.values");

async function insertPayments(runner, plan, marker, manifest, methodCounts) {
  const splits = paymentSplits(plan.index, plan.effectiveTotal);
  const paymentRows = [];
  for (let paymentIndex = 0; paymentIndex < splits.length; paymentIndex += 1) {
    const id = randomUUID();
    const anchor = plan.invoiceDate || addDays(plan.stay.arrival, -8);
    const paidAt = dateTime(addDays(anchor, [-3, 1, 8, 18][paymentIndex]), 4 + paymentIndex * 3);
    const method = METHODS[(plan.index + paymentIndex) % METHODS.length];
    const reference = paymentReference(method, marker, plan.ordinal, paymentIndex);
    await runner.query(
      "INSERT INTO payments (id, booking_id, amount, currency_code, method, external_reference, " +
        "submission_key, paid_at, received_by_staff_account_id, created_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)",
      [
        id,
        plan.bookingId,
        money(splits[paymentIndex]),
        plan.currency,
        method,
        reference,
        paidAt,
        plan.staffAccountId,
        paidAt,
      ],
    );
    paymentRows.push({ id, paidAt, method, amount: splits[paymentIndex], reference });
    manifest.payments.push(id);
    methodCounts[method] += 1;
  }
  return paymentRows;
}

module.exports = { insertPayments };
