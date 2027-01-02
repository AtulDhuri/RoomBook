/*
 * The "Add past booking" form. Only shapes are checked here; date limits that
 * depend on the business date belong to the service.
 */
import { BookingRequestValidationError } from "../bookings/booking.dto";
import { isCanonicalDate } from "../common/dates/stay-dates";
import { isGuestFullNameValid, isGuestPhoneValid } from "../guests/guest-validation";
import { PAYMENT_METHODS, PaymentMethod } from "../payments/payment.entity";
import { isRoomUuid, parseExactRoomRate } from "../rooms/room-validation";

export const PAST_PAYMENT_ROWS = 3;

export interface PastPayment {
  readonly row: number;
  readonly amount: string;
  readonly amountMinorUnits: number;
  readonly date: string;
  readonly method: PaymentMethod;
}

export interface PastBookingDto {
  readonly guestName: string;
  readonly guestPhone: string;
  readonly guestEmail: string;
  readonly guestAddress: string;
  readonly identityReference: string;
  readonly roomId: string;
  readonly stayStatus: "completed" | "staying";
  readonly arrivalDate: string;
  readonly departureDate: string;
  readonly adultCount: number;
  readonly childCount: number;
  readonly totalAmount: number;
  readonly payments: readonly PastPayment[];
}

const rows = Array.from({ length: PAST_PAYMENT_ROWS }, (_, index) => index + 1);

const FIELDS = new Set([
  "_csrf",
  "guestName",
  "guestPhone",
  "guestEmail",
  "guestAddress",
  "identityReference",
  "roomId",
  "stayStatus",
  "arrivalDate",
  "departureDate",
  "adultCount",
  "childCount",
  "totalAmount",
  ...rows.flatMap((row) => [`paymentAmount${row}`, `paymentDate${row}`, `paymentMethod${row}`]),
]);

export function parsePastBookingDto(body: unknown): PastBookingDto {
  const source = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const issues: { field: string; rule: string }[] = [];
  const reject = (field: string, rule: string): void => {
    issues.push({ field, rule });
  };
  const text = (field: string): string => {
    const value = source[field];
    return typeof value === "string" ? value.trim() : "";
  };
  const count = (field: string, minimum: number, rule: string): number => {
    const value = /^\d{1,2}$/.test(text(field)) ? Number(text(field)) : -1;
    if (value < minimum || value > 20) reject(field, rule);
    return value;
  };

  for (const field of Object.keys(source)) {
    if (!FIELDS.has(field)) reject(field, "This field is not accepted.");
  }

  if (!isGuestFullNameValid(text("guestName"))) reject("guestName", "Enter the guest's name.");
  if (!isGuestPhoneValid(text("guestPhone"))) reject("guestPhone", "Enter a mobile number with 10 to 12 digits.");
  if (!isRoomUuid(text("roomId"))) reject("roomId", "Choose a room.");
  const stayStatus = text("stayStatus");
  if (stayStatus !== "completed" && stayStatus !== "staying") reject("stayStatus", "Choose the stay status.");
  if (!isCanonicalDate(text("arrivalDate"))) reject("arrivalDate", "Choose the check-in date.");
  if (!isCanonicalDate(text("departureDate"))) reject("departureDate", "Choose the check-out date.");
  const adultCount = count("adultCount", 1, "Enter the number of adults, from 1 to 20.");
  const childCount = count("childCount", 0, "Enter the number of children. Use 0 if none.");
  const totalAmount = /^[1-9]\d{0,8}$/.test(text("totalAmount")) ? Number(text("totalAmount")) : 0;
  if (totalAmount === 0) reject("totalAmount", "Enter the amount charged in whole rupees, like 4500.");

  const payments: PastPayment[] = [];
  for (const row of rows) {
    const amountText = text(`paymentAmount${row}`);
    const date = text(`paymentDate${row}`);
    const method = text(`paymentMethod${row}`);
    if (amountText === "" && date === "" && method === "") continue;

    const amount = parseExactRoomRate(amountText);
    const validAmount = amount !== null && amount.minorUnits > 0;
    const validMethod = (PAYMENT_METHODS as readonly string[]).includes(method);
    if (!validAmount) reject(`paymentAmount${row}`, "Enter the money received, like 500.");
    if (!isCanonicalDate(date)) reject(`paymentDate${row}`, "Choose the date the money was received.");
    if (!validMethod) reject(`paymentMethod${row}`, "Choose how the money was paid.");
    if (validAmount && validMethod) {
      payments.push({
        row,
        amount: amount.normalized,
        amountMinorUnits: amount.minorUnits,
        date,
        method: method as PaymentMethod,
      });
    }
  }

  if (issues.length > 0) throw new BookingRequestValidationError(issues);

  return {
    guestName: text("guestName"),
    guestPhone: text("guestPhone"),
    guestEmail: text("guestEmail"),
    guestAddress: text("guestAddress"),
    identityReference: text("identityReference"),
    roomId: text("roomId").toLowerCase(),
    stayStatus: stayStatus as PastBookingDto["stayStatus"],
    arrivalDate: text("arrivalDate"),
    departureDate: text("departureDate"),
    adultCount,
    childCount,
    totalAmount,
    payments,
  };
}
