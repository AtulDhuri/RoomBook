import "reflect-metadata";
import { buildBill } from "../../../src/billing/bill-model";
import { parseHotelDetails } from "../../../src/billing/hotel-details.dto";
import { nightTax, stayTax, TaxRule } from "../../../src/billing/tax";

const added: TaxRule = {
  mode: "added",
  name: "GST",
  rate: 500,
  freeUpTo: 1000,
  highAbove: 7500,
  highRate: 1800,
};

describe("room tax", () => {
  it("picks the rate from each night's price", () => {
    expect(nightTax(100_000, added).tax).toBe(0);
    expect(nightTax(100_100, added).tax).toBe(5_005);
    expect(nightTax(750_000, added).tax).toBe(37_500);
    expect(nightTax(750_100, added).tax).toBe(135_018);
  });

  it("takes tax out of a price that already includes it", () => {
    expect(nightTax(210_000, { ...added, mode: "included" })).toMatchObject({
      net: 200_000,
      tax: 10_000,
      total: 210_000,
    });
  });

  it("charges nothing without a rule", () => {
    expect(stayTax([250_000, 250_000], null)).toEqual({
      net: 500_000,
      tax: 0,
      total: 500_000,
    });
  });

  it("shows the tax on the bill in two halves", () => {
    const bill = buildBill(
      [
        {
          id: "1",
          status: "confirmed",
          accommodationTotal: "2625.00",
          taxRule: JSON.stringify(added),
        } as never,
      ],
      [{ bookingId: "1", nightlyRate: "2500.00" } as never],
      [],
    );

    expect(bill.total).toBe("2625.00");
    expect(bill.tax).toMatchObject({
      beforeTax: "2500.00",
      amount: "125.00",
      halves: { central: "62.50", state: "62.50" },
    });
  });

  it("reads the settings form and leaves tax off by default", () => {
    const rule = (body: Record<string, string>) =>
      JSON.parse(parseHotelDetails({ hotelName: "A", accommodationSacCode: "996311", ...body }).taxRule);

    expect(rule({}).mode).toBe("none");
    expect(rule({ taxMode: "added", taxPercent: "12.5" }).rate).toBe(1250);
    expect(() => rule({ taxPercent: "abc" })).toThrow();
  });
});
