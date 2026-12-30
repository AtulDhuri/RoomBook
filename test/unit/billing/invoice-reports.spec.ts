import { BadRequestException } from "@nestjs/common";
import { financialYearForDate, formatInvoiceNumber } from "../../../src/billing/invoice-number";
import { kolkataBoundary, parseCaReportPeriod, spreadsheetSafeText } from "../../../src/billing/ca-report";

jest.setTimeout(20_000);

describe("invoice numbering", () => {
  it.each([
    ["2025-03-31", "2024-25"],
    ["2025-04-01", "2025-26"],
    ["2026-03-31", "2025-26"],
    ["2026-04-01", "2026-27"],
  ])("uses the Indian FY boundary for %s", (date, expected) => {
    expect(financialYearForDate(date)).toBe(expected);
  });

  it("formats a fixed-width independently scoped number", () => {
    expect(formatInvoiceNumber("2025-26", 1)).toBe("INV/25-26/000001");
    expect(formatInvoiceNumber("2025-26", 999999)).toBe("INV/25-26/999999");
  });
});

describe("CA report filters", () => {
  it("normalizes month and FY filters to half-open periods", () => {
    expect(parseCaReportPeriod({ month: "2025-02" }, "2025-02-10")).toMatchObject({
      from: "2025-02-01",
      toInclusive: "2025-02-28",
      toExclusive: "2025-03-01",
    });
    expect(parseCaReportPeriod({ fy: "2025-26" }, "2025-08-10")).toMatchObject({
      from: "2025-04-01",
      toInclusive: "2026-03-31",
      toExclusive: "2026-04-01",
    });
  });

  it("rejects incomplete, reversed, and mixed filters", () => {
    expect(() => parseCaReportPeriod({ from: "2025-01-01" }, "2025-01-01")).toThrow(BadRequestException);
    expect(() => parseCaReportPeriod({ from: "2025-02-02", to: "2025-02-01" }, "2025-01-01")).toThrow(
      BadRequestException,
    );
    expect(() => parseCaReportPeriod({ month: "2025-01", fy: "2024-25" }, "2025-01-01")).toThrow(BadRequestException);
  });

  it("uses Asia/Kolkata midnight boundaries", () => {
    expect(kolkataBoundary("2025-04-01").toISOString()).toBe("2025-03-31T18:30:00.000Z");
  });
});

describe("spreadsheet text safety", () => {
  it.each(["=1+1", "+SUM(A1:A2)", "-2+3", "@cmd"])("neutralizes %s", (value) => {
    expect(spreadsheetSafeText(value)).toBe(`'${value}`);
  });
  it("preserves ordinary text", () => expect(spreadsheetSafeText("INV/25-26/000001")).toBe("INV/25-26/000001"));
});

describe("CA workbook", () => {
  it("creates a valid workbook with the required worksheets and columns", async () => {
    const invoices: unknown[] = [];
    const links: unknown[] = [];
    const payments: unknown[] = [];
    const repositories = new Map<string, any>([
      [
        "IssuedInvoice",
        {
          createQueryBuilder: () => {
            const query: any = {
              where: () => query,
              orderBy: () => query,
              addOrderBy: () => query,
              getMany: async () => invoices,
            };
            return query;
          },
          find: async () => invoices,
        },
      ],
      ["InvoiceBooking", { find: async () => links }],
      ["Payment", { find: async () => payments }],
    ]);
    const database = {
      getRepository: (entity: { name: string }) => repositories.get(entity.name),
    };
    const settings = { getSettings: async () => ({ hotelName: "Test Hotel" }) };
    const audit = { record: async () => undefined };
    const clock = { now: () => new Date("2026-04-01T06:30:00.000Z") };
    const { CaReportService } = await import("../../../src/billing/ca-report.service");
    const ExcelJS = (await import("exceljs")).default;
    const service = new CaReportService(database as any, settings as any, audit as any, clock as any);
    const period = parseCaReportPeriod({ from: "2026-04-01", to: "2026-04-30" }, "2026-04-30");
    const buffer = await service.workbook(period, {
      staffAccountId: "00000000-0000-0000-0000-000000000001",
      sourceIp: "127.0.0.1",
    });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);

    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      "Sales Register",
      "Payment Collections",
      "Advance Payments",
      "Credit Notes & Refunds",
      "GST Summary",
      "Monthly Reconciliation",
    ]);
    expect(workbook.getWorksheet("Sales Register")!.getRow(4).values).toEqual(
      expect.arrayContaining(["Invoice Number", "Invoice Date", "Guest GSTIN", "GST Rate", "Invoice Status"]),
    );
    expect(workbook.getWorksheet("Payment Collections")!.getRow(4).values).toEqual(
      expect.arrayContaining(["Payment Date", "Payment Reference", "Payment Status"]),
    );
    expect(workbook.getWorksheet("Monthly Reconciliation")!.views[0]).toMatchObject({ state: "frozen", ySplit: 4 });
  });
});
