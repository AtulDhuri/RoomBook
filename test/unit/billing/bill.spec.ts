import "reflect-metadata";
import { buildBill } from "../../../src/billing/bill-model";
import { parseHotelDetails } from "../../../src/billing/hotel-details.dto";

function booking(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    bookingReference: `BK-${id}`,
    status: "confirmed",
    accommodationTotal: "3000.00",
    assessedCancellationCharge: null,
    arrivalDate: "2027-01-02",
    departureDate: "2027-01-04",
    room: { roomNumber: id, roomType: "Deluxe" },
    ...overrides,
  } as never;
}

function payment(bookingId: string, amount: string) {
  return { bookingId, amount, method: "cash", paidAt: new Date() } as never;
}

describe("bill", () => {
  it("totals several rooms and keeps each room's balance separate", () => {
    const bill = buildBill(
      [booking("1"), booking("2")],
      [],
      [payment("1", "3500.00"), payment("2", "1000.50")],
    );

    expect(bill.total).toBe("6000.00");
    expect(bill.paid).toBe("4500.50");
    expect(bill.balance).toBe("1999.50");
    expect(bill.extra).toBe("500.00");
  });

  it("charges only the cancellation charge for a cancelled booking", () => {
    const bill = buildBill(
      [
        booking("1", {
          status: "cancelled",
          assessedCancellationCharge: "750.00",
        }),
      ],
      [],
      [],
    );

    expect(bill.total).toBe("750.00");
    expect(bill.rooms[0].chargeLabel).toBe("Cancellation charge");
  });
});

describe("hotel details form", () => {
  it("trims values and requires the hotel name", () => {
    expect(parseHotelDetails({ hotelName: "  Sea View  ", accommodationSacCode: "996311" }).hotelName).toBe(
      "Sea View",
    );
    expect(() => parseHotelDetails({ hotelName: " ", accommodationSacCode: "996311" })).toThrow();
  });

  it("rejects unknown fields and values that are too long", () => {
    expect(() =>
      parseHotelDetails({ hotelName: "A", accommodationSacCode: "996311", currencyCode: "USD" }),
    ).toThrow();
    expect(() => parseHotelDetails({ hotelName: "A".repeat(121), accommodationSacCode: "996311" })).toThrow();
  });
});

describe("accommodation SAC settings", () => {
  it("accepts a six-digit numeric SAC and rejects empty or malformed values", () => {
    expect(parseHotelDetails({ hotelName: "A", accommodationSacCode: "996311" }).accommodationSacCode).toBe("996311");
    expect(() => parseHotelDetails({ hotelName: "A", accommodationSacCode: "" })).toThrow();
    expect(() => parseHotelDetails({ hotelName: "A", accommodationSacCode: "99631" })).toThrow();
    expect(() => parseHotelDetails({ hotelName: "A", accommodationSacCode: "99A311" })).toThrow();
  });
});
