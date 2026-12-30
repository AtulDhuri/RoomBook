import type { BookingNightlyRate } from "../bookings/booking-nightly-rate.entity";
import type { Booking } from "../bookings/booking.entity";
import { formatMinorUnits, parseExactMoney } from "../common/money/exact-money";
import type { Payment } from "../payments/payment.entity";
import { nightTax, parseTaxRule } from "./tax";

export const METHOD_LABELS: Record<Payment["method"], string> = {
  cash: "Cash",
  card_recorded: "Card",
  bank_transfer: "Bank transfer",
  other: "Other",
  upi: "UPI",
};

function minor(value: string | null | undefined): number {
  return parseExactMoney(value ?? "0.00")?.minorUnits ?? 0;
}

/**
 * One bill for one or more rooms booked together. Amounts come from the saved
 * booking, nightly-rate, and payment records; nothing is repriced.
 */
export function buildBill(
  bookings: readonly Booking[],
  nightlyRates: readonly BookingNightlyRate[],
  payments: readonly Payment[],
) {
  let total = 0;
  let paid = 0;
  let balance = 0;
  let extra = 0;
  let net = 0;
  let tax = 0;
  let taxName = "";
  let taxIncluded = false;

  const rooms = bookings.map((booking) => {
    const closed =
      booking.status === "cancelled" || booking.status === "no_show";
    const charge = minor(
      closed ? booking.assessedCancellationCharge : booking.accommodationTotal,
    );
    const received = payments
      .filter((payment) => payment.bookingId === booking.id)
      .reduce((sum, payment) => sum + minor(payment.amount), 0);
    total += charge;
    const rule = parseTaxRule(booking.taxRule);
    if (rule !== null && !closed) {
      taxName = rule.name;
      taxIncluded = rule.mode === "included";
      for (const rate of nightlyRates) {
        if (rate.bookingId === booking.id) {
          const night = nightTax(minor(rate.nightlyRate), rule);
          net += night.net;
          tax += night.tax;
        }
      }
    } else {
      net += charge;
    }
    paid += received;
    // Per room, as payments are recorded per booking.
    balance += Math.max(charge - received, 0);
    extra += Math.max(received - charge, 0);

    return {
      bookingReference: booking.bookingReference,
      roomNumber: booking.room?.roomNumber ?? "-",
      roomType: booking.room?.roomType ?? "",
      arrivalDate: booking.arrivalDate,
      departureDate: booking.departureDate,
      chargeLabel:
        booking.status === "cancelled"
          ? "Cancellation charge"
          : booking.status === "no_show"
            ? "No-show charge"
            : "",
      charge: formatMinorUnits(charge),
      nights: closed
        ? []
        : nightlyRates.filter((rate) => rate.bookingId === booking.id),
    };
  });

  return {
    rooms,
    payments: payments.map((payment) => ({
      paidAt: payment.paidAt,
      method: METHOD_LABELS[payment.method],
      amount: payment.amount,
      reference: payment.externalReference,
    })),
    total: formatMinorUnits(total),
    tax:
      tax > 0
        ? {
            name: taxName,
            included: taxIncluded,
            amount: formatMinorUnits(tax),
            beforeTax: formatMinorUnits(net),
            // Within one state GST is shown as two equal halves.
            halves:
              taxName.toUpperCase() === "GST"
                ? {
                    central: formatMinorUnits(Math.floor(tax / 2)),
                    state: formatMinorUnits(tax - Math.floor(tax / 2)),
                  }
                : null,
          }
        : null,
    paid: formatMinorUnits(paid),
    balance: formatMinorUnits(balance),
    hasExtra: extra > 0,
    extra: formatMinorUnits(extra),
  };
}
