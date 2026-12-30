"use strict";

const { randomUUID } = require("node:crypto");
const { METHOD_LABELS } = require("./ca-report-fixtures.constants");
const { dateTime, financialYear, invoiceNumber, money } = require("./ca-report-fixtures.values");

function createSnapshot(plan, paymentRows, settings, sac, issuedAt, invoiceGross) {
  return {
    hotel: {
      name: settings.hotel_name || "Hotel",
      address: settings.hotel_address || "",
      phone: settings.hotel_phone || "",
      email: settings.hotel_email || "",
      gstin: settings.hotel_tax_id || "",
      billNote: settings.bill_note || "",
    },
    guest: {
      name: plan.guest.fullName,
      phone: plan.guest.phone,
      email: plan.guest.email,
      address: plan.guest.address,
      gstin: "",
    },
    rooms: [
      {
        bookingId: plan.bookingId,
        bookingReference: plan.reference,
        roomNumber: plan.room.room_number,
        roomType: plan.room.room_type || "Room",
        arrivalDate: plan.stay.arrival,
        departureDate: plan.stay.departure,
        chargeLabel:
          plan.stay.status === "cancelled"
            ? "Cancellation charge"
            : plan.stay.status === "no_show"
              ? "No-show charge"
              : "",
        charge: money(invoiceGross),
        nights: plan.closed
          ? []
          : plan.nights.map((night) => ({
              stayDate: night,
              amount: money(plan.nightlyNet),
              taxable: money(plan.nightlyNet),
              tax: money(plan.nightlyTax),
              total: money(plan.nightlyNet + plan.nightlyTax),
              taxRateBasisPoints: plan.rate,
            })),
      },
    ],
    payments: paymentRows
      .filter((payment) => payment.paidAt <= issuedAt)
      .map((payment) => ({
        paymentId: payment.id,
        bookingId: plan.bookingId,
        paidAt: payment.paidAt.toISOString(),
        method: METHOD_LABELS[payment.method],
        amount: money(payment.amount),
        reference: payment.reference,
      })),
    taxName: plan.closed ? "" : "GST",
    taxIncluded: false,
    sac,
    limitations: [
      "Synthetic local data for report and pagination validation.",
      "IGST, refunds, and credit notes are not modeled.",
    ],
  };
}

async function insertInvoice(runner, plan, paymentRows, settings, sac, reserveSequence, manifest) {
  const invoiceId = randomUUID();
  const fy = financialYear(plan.invoiceDate);
  const sequence = await reserveSequence(fy);
  const number = invoiceNumber(fy, sequence);
  const issuedAt = dateTime(plan.invoiceDate, 10);
  const invoiceNet = plan.closed ? plan.effectiveTotal : plan.netTotal;
  const invoiceTax = plan.closed ? 0 : plan.taxTotal;
  const invoiceGross = plan.effectiveTotal;
  const paidAtIssue = paymentRows
    .filter((payment) => payment.paidAt <= issuedAt)
    .reduce((sum, payment) => sum + payment.amount, 0);
  const snapshot = createSnapshot(plan, paymentRows, settings, sac, issuedAt, invoiceGross);
  await runner.query(
    `INSERT INTO issued_invoices
      (id, invoice_number, financial_year, sequence_number, invoice_date, status, issued_at, currency_code,
       taxable_total, cgst_total, sgst_total, igst_total, tax_total, grand_total, paid_at_issue,
       outstanding_at_issue, snapshot, issued_by_staff_account_id)
     VALUES (?, ?, ?, ?, ?, 'issued', ?, ?, ?, ?, ?, '0.00', ?, ?, ?, ?, ?, ?)`,
    [
      invoiceId,
      number,
      fy,
      sequence,
      plan.invoiceDate,
      issuedAt,
      plan.currency,
      money(invoiceNet),
      money(Math.floor(invoiceTax / 2)),
      money(invoiceTax - Math.floor(invoiceTax / 2)),
      money(invoiceTax),
      money(invoiceGross),
      money(paidAtIssue),
      money(Math.max(invoiceGross - paidAtIssue, 0)),
      JSON.stringify(snapshot),
      plan.staffAccountId,
    ],
  );
  await runner.query("INSERT INTO invoice_bookings (invoice_id, booking_id, booking_reference) VALUES (?, ?, ?)", [
    invoiceId,
    plan.bookingId,
    plan.reference,
  ]);
  manifest.invoices.push(invoiceId);
}

module.exports = { createSnapshot, insertInvoice };
