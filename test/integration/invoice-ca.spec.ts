import ExcelJS from "exceljs";
import { financialYearForDate } from "../../src/billing/invoice-number";
import { book, Client, day, Harness, makeGuest, makeRoom, startHarness, suite } from "./harness";

jest.setTimeout(120_000);

suite("immutable invoices, SAC snapshots, and CA reports", () => {
  let h: Harness;
  let admin: Client;

  beforeAll(async () => {
    h = await startHarness();
    admin = await h.admin();
  });

  afterAll(async () => h?.close());

  const setSac = async (sac: string) => {
    await admin.get("/settings");
    return admin.post("/settings", {
      hotelName: "QA Invoice Hotel",
      accommodationSacCode: sac,
      taxMode: "added",
      taxName: "GST",
      taxPercent: "5",
      taxFreeUpTo: "0",
      taxHighAbove: "0",
      taxHighPercent: "5",
    });
  };

  const makeBooking = async (name: string, offset: number) => {
    const room = await makeRoom(h, admin, "1000.00");
    const guest = await makeGuest(h, admin, name);
    return book(h, admin, guest.id, room.id, offset, offset + 1);
  };

  const issue = async (bookingId: string) => {
    await admin.get(`/bookings/${bookingId}/bill?rooms=one`);
    return admin.post(`/bookings/${bookingId}/invoice`, { rooms: "one" });
  };

  it("seeds the suggested SAC and validates administrator updates", async () => {
    const [initial] = await h.sql<{ accommodation_sac_code: string }>(
      "SELECT accommodation_sac_code FROM property_settings WHERE id = 1",
    );
    expect(initial.accommodation_sac_code).toBe("996311");
    expect((await setSac("996312")).status).toBe(303);
    expect((await setSac("99A312")).status).toBe(400);
    expect((await setSac("")).status).toBe(400);
  });

  it("captures SAC and invoice identity once, then reprints without renumbering", async () => {
    expect((await setSac("996312")).status).toBe(303);
    const first = await makeBooking("Invoice Snapshot Guest", 40);
    expect((await issue(first.id)).status).toBe(303);

    const [issued] = await h.sql<any>(
      "SELECT i.id, i.invoice_number, i.financial_year, i.sequence_number, i.snapshot " +
        "FROM issued_invoices i JOIN invoice_bookings b ON b.invoice_id = i.id WHERE b.booking_id = ?",
      [first.id],
    );
    const snapshot = typeof issued.snapshot === "string" ? JSON.parse(issued.snapshot) : issued.snapshot;
    expect(issued.invoice_number).toBe(`INV/${financialYearForDate(day()).slice(2)}/000001`);
    expect(issued.sequence_number).toBe(1);
    expect(snapshot.sac).toBe("996312");

    expect((await setSac("996313")).status).toBe(303);
    expect((await issue(first.id)).status).toBe(303);
    expect((await h.sql<any>("SELECT id FROM issued_invoices")).length).toBe(1);
    const reprint = await admin.get(`/bookings/${first.id}/bill`);
    expect(reprint.status).toBe(200);
    expect(reprint.text).toContain(issued.invoice_number);
    expect(reprint.text).toContain("996312");
    expect(reprint.text).not.toContain("996313");
  });

  it("serializes concurrent allocations and exports a valid SAC-aware workbook", async () => {
    expect((await setSac("996313")).status).toBe(303);
    const left = await makeBooking("Concurrent Invoice Left", 42);
    const right = await makeBooking("Concurrent Invoice Right", 44);
    await Promise.all([
      (async () => {
        const client = await h.admin();
        await client.get(`/bookings/${left.id}/bill?rooms=one`);
        return client.post(`/bookings/${left.id}/invoice`, { rooms: "one" });
      })(),
      (async () => {
        const client = await h.admin();
        await client.get(`/bookings/${right.id}/bill?rooms=one`);
        return client.post(`/bookings/${right.id}/invoice`, { rooms: "one" });
      })(),
    ]).then((responses) => responses.forEach((response) => expect(response.status).toBe(303)));

    const rows = await h.sql<any>(
      "SELECT invoice_number, sequence_number, snapshot FROM issued_invoices ORDER BY sequence_number",
    );
    expect(rows.map((row) => row.sequence_number)).toEqual([1, 2, 3]);
    expect(new Set(rows.map((row) => row.invoice_number)).size).toBe(3);
    for (const row of rows.slice(1)) {
      const snapshot = typeof row.snapshot === "string" ? JSON.parse(row.snapshot) : row.snapshot;
      expect(snapshot.sac).toBe("996313");
    }

    const response = await fetch(`${h.base}/reports/ca/download?from=${day()}&to=${day()}`, {
      redirect: "manual",
      headers: { cookie: [...admin.cookies].map(([key, value]) => `${key}=${value}`).join("; ") },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()) as never);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      "Sales Register",
      "Payment Collections",
      "Advance Payments",
      "Credit Notes & Refunds",
      "GST Summary",
      "Monthly Reconciliation",
    ]);
    const sales = workbook.getWorksheet("Sales Register")!;
    expect(sales.getColumn(9).values).toEqual(expect.arrayContaining(["996312", "996313"]));
    expect(workbook.getWorksheet("GST Summary")!.getColumn(2).values).toEqual(
      expect.arrayContaining(["996312", "996313"]),
    );
  });
});
