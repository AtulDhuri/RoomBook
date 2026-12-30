import { Inject, Injectable } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import ExcelJS from "exceljs";
import { DataSource, In, LessThan } from "typeorm";
import { AuditOutcome } from "../audit/audit-event.entity";
import { AuditAction, AuditService } from "../audit/audit.service";
import { formatMinorUnits, parseExactMoney } from "../common/money/exact-money";
import { Payment } from "../payments/payment.entity";
import { METHOD_LABELS } from "./bill-model";
import { PropertySettingsService } from "../property/property-settings.service";
import { SERVER_CLOCK, ServerClock } from "../property/server-clock";
import { InvoiceBooking } from "./invoice-booking.entity";
import { IssuedInvoice } from "./invoice.entity";
import { CaReportPeriod, kolkataBoundary, spreadsheetSafeText } from "./ca-report";

const mu = (value: string) => parseExactMoney(value)?.minorUnits ?? 0;
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
const excelDate = (value: string): Date => new Date(`${value}T00:00:00.000Z`);
export interface CaReportActor { staffAccountId: string; sourceIp: string; }

@Injectable()
export class CaReportService {
  constructor(@InjectDataSource() private readonly db: DataSource, private readonly settings: PropertySettingsService,
    private readonly audit: AuditService, @Inject(SERVER_CLOCK) private readonly clock: ServerClock) {}

  async build(period: CaReportPeriod) {
    const invoices = await this.db.getRepository(IssuedInvoice).createQueryBuilder("invoice")
      .where("invoice.invoiceDate >= :from AND invoice.invoiceDate < :to", { from: period.from, to: period.toExclusive })
      .orderBy("invoice.invoiceDate", "ASC").addOrderBy("invoice.invoiceNumber", "ASC").getMany();
    const allLinks = await this.db.getRepository(InvoiceBooking).find();
    const allInvoices = await this.db.getRepository(IssuedInvoice).find();
    const linkByBooking = new Map(allLinks.map((link) => [link.bookingId, link.invoiceId]));
    const bookingIdsByInvoice = new Map<string, string[]>();
    for (const link of allLinks) {
      const ids = bookingIdsByInvoice.get(link.invoiceId) ?? [];
      ids.push(link.bookingId);
      bookingIdsByInvoice.set(link.invoiceId, ids);
    }
    const invoiceById = new Map(allInvoices.map((invoice) => [invoice.id, invoice]));
    const paymentRows = await this.db.getRepository(Payment).find({
      where: { paidAt: LessThan(kolkataBoundary(period.toExclusive)) }, order: { paidAt: "ASC", id: "ASC" },
    });
    const paidByBooking = new Map<string, number>();
    for (const payment of paymentRows) {
      paidByBooking.set(payment.bookingId, (paidByBooking.get(payment.bookingId) ?? 0) + mu(payment.amount));
    }
    const collections = paymentRows.filter((payment) => payment.paidAt >= kolkataBoundary(period.from) && linkByBooking.has(payment.bookingId));
    const selectedCollections = collections.map((payment) => ({ payment, invoice: invoiceById.get(linkByBooking.get(payment.bookingId)!) ?? null }));
    const outstanding = invoices.map((invoice) => {
      const paid = sum((bookingIdsByInvoice.get(invoice.id) ?? []).map((bookingId) => paidByBooking.get(bookingId) ?? 0));
      return Math.max(mu(invoice.grandTotal) - paid, 0);
    });
    const gst = new Map<string, { fy: string; sac: string; rate: number; supply: string; taxable: number; cgst: number; sgst: number; igst: number }>();
    const addGst = (invoice: IssuedInvoice, rate: number, taxable: number, tax: number, igst = 0) => {
      const supply = invoice.snapshot.guest.gstin ? "B2B" : "B2C";
      const key = `${invoice.financialYear}|${invoice.snapshot.sac}|${rate}|${supply}`;
      const row = gst.get(key) ?? { fy: invoice.financialYear, sac: invoice.snapshot.sac, rate, supply, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
      row.taxable += taxable;
      row.cgst += Math.floor(tax / 2);
      row.sgst += tax - Math.floor(tax / 2);
      row.igst += igst;
      gst.set(key, row);
    };
    for (const invoice of invoices) {
      let detailedTaxable = 0;
      let detailedTax = 0;
      for (const room of invoice.snapshot.rooms) for (const night of room.nights) {
        const taxable = mu(night.taxable);
        const tax = mu(night.tax);
        detailedTaxable += taxable;
        detailedTax += tax;
        addGst(invoice, night.taxRateBasisPoints, taxable, tax);
      }
      const remainingTaxable = mu(invoice.taxableTotal) - detailedTaxable;
      const remainingTax = mu(invoice.taxTotal) - detailedTax;
      if (remainingTaxable !== 0 || remainingTax !== 0) {
        // Cancellation/no-show charges have no nightly tax row. Their stored
        // invoice values remain authoritative and are not recalculated.
        addGst(invoice, 0, remainingTaxable, remainingTax, mu(invoice.igstTotal));
      }
    }
    return { period, invoices, selectedCollections, gst: [...gst.values()], outstanding,
      totals: { sales: formatMinorUnits(sum(invoices.map((i) => mu(i.grandTotal)))), taxable: formatMinorUnits(sum(invoices.map((i) => mu(i.taxableTotal)))), cgst: formatMinorUnits(sum(invoices.map((i) => mu(i.cgstTotal)))), sgst: formatMinorUnits(sum(invoices.map((i) => mu(i.sgstTotal)))), igst: formatMinorUnits(sum(invoices.map((i) => mu(i.igstTotal)))), collections: formatMinorUnits(sum(collections.map((p) => mu(p.amount)))), outstanding: formatMinorUnits(sum(outstanding)), refunds: null },
      limitations: ["Reports begin with invoices issued after this feature was installed; older bookings are not backfilled.", "Legacy invoices issued before SAC configuration may have a blank SAC. Guest GSTIN is unavailable, so current supplies are shown as B2C.", "The system has no IGST, credit-note, refund, or authoritative advance-payment records. IGST remains the stored zero value; unavailable credits, refunds, and advances are left blank or on empty sheets.", "Reconciliation covers issued invoices and linked payment records only; collections before invoice issuance can affect opening balances."],
    };
  }

  async workbook(period: CaReportPeriod, actor: CaReportActor): Promise<Buffer> {
    const report = await this.build(period); const hotel = await this.settings.getSettings(); const workbook = new ExcelJS.Workbook();
    workbook.creator = "Room Booking"; workbook.created = this.clock.now();
    const setup = (name: string, columns: { header: string; key: string; width?: number }[]) => {
      const sheet = workbook.addWorksheet(name); sheet.addRow([spreadsheetSafeText(hotel.hotelName || "Hotel")]); sheet.addRow([`CA report: ${period.label}`]); sheet.addRow([]); sheet.columns = columns.map((c) => ({ ...c, width: c.width ?? 18 }));
      const header = sheet.addRow(columns.map((c) => c.header)); header.font = { bold: true }; header.eachCell((cell) => { cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9EAF7" } }; });
      sheet.views = [{ state: "frozen", ySplit: 4 }]; sheet.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: columns.length } }; return sheet;
    };
    const sales = setup("Sales Register", [
      { header: "Invoice Number", key: "number", width: 22 },
      { header: "Invoice Date", key: "date", width: 14 },
      { header: "Booking Reference", key: "booking", width: 22 },
      { header: "Guest Name", key: "guest", width: 24 },
      { header: "Guest GSTIN", key: "gstin", width: 18 },
      { header: "Room Number", key: "room", width: 18 },
      { header: "Check-in Date", key: "arrival", width: 14 },
      { header: "Check-out Date", key: "departure", width: 14 },
      { header: "SAC Code", key: "sac", width: 12 },
      { header: "Gross Amount", key: "gross" },
      { header: "Discount", key: "discount" },
      { header: "Taxable Amount", key: "taxable" },
      { header: "GST Rate", key: "rate", width: 16 },
      { header: "CGST", key: "cgst" },
      { header: "SGST", key: "sgst" },
      { header: "IGST", key: "igst" },
      { header: "Invoice Total", key: "total" },
      { header: "Invoice Status", key: "status", width: 16 },
    ]);
    for (const invoice of report.invoices) {
      const rooms = invoice.snapshot.rooms;
      const rates = [...new Set(rooms.flatMap((room) => room.nights.map((night) => night.taxRateBasisPoints / 100)))];
      sales.addRow({
        number: spreadsheetSafeText(invoice.invoiceNumber), date: excelDate(invoice.invoiceDate),
        booking: spreadsheetSafeText(rooms.map((room) => room.bookingReference).join(", ")),
        guest: spreadsheetSafeText(invoice.snapshot.guest.name), gstin: spreadsheetSafeText(invoice.snapshot.guest.gstin),
        room: spreadsheetSafeText(rooms.map((room) => room.roomNumber).join(", ")),
        arrival: rooms.length === 0 ? "" : excelDate(rooms.map((room) => room.arrivalDate).sort()[0]),
        departure: rooms.length === 0 ? "" : excelDate(rooms.map((room) => room.departureDate).sort().at(-1)!),
        sac: spreadsheetSafeText(invoice.snapshot.sac), gross: Number(invoice.grandTotal), discount: "",
        taxable: Number(invoice.taxableTotal), rate: rates.length === 0 ? "" : rates.map((rate) => `${rate.toFixed(2)}%`).join(", "),
        cgst: Number(invoice.cgstTotal), sgst: Number(invoice.sgstTotal), igst: Number(invoice.igstTotal),
        total: Number(invoice.grandTotal), status: invoice.status === "issued" ? "Issued" : spreadsheetSafeText(invoice.status),
      });
    }
    this.totalRow(sales, 10, 17); this.moneyColumns(sales, [10, 11, 12, 14, 15, 16, 17]);
    for (const column of [2, 7, 8]) sales.getColumn(column).numFmt = "dd-mmm-yyyy";

    const pay = setup("Payment Collections", [
      { header: "Payment Date", key: "date", width: 22 }, { header: "Payment Reference", key: "reference", width: 24 },
      { header: "Invoice Number", key: "invoice", width: 22 }, { header: "Booking Reference", key: "booking", width: 20 },
      { header: "Payment Method", key: "method", width: 18 }, { header: "Amount", key: "amount" },
      { header: "Payment Status", key: "status", width: 18 },
    ]);
    for (const row of report.selectedCollections) pay.addRow({
      date: row.payment.paidAt, reference: spreadsheetSafeText(row.payment.externalReference),
      invoice: spreadsheetSafeText(row.invoice?.invoiceNumber ?? ""),
      booking: spreadsheetSafeText(row.invoice?.snapshot.rooms.find((room) => room.bookingId === row.payment.bookingId)?.bookingReference ?? ""),
      method: spreadsheetSafeText(METHOD_LABELS[row.payment.method]), amount: Number(row.payment.amount), status: "Recorded",
    });
    this.totalRow(pay, 6, 6); this.moneyColumns(pay, [6]); pay.getColumn(1).numFmt = "dd-mmm-yyyy hh:mm";

    this.emptySheet(workbook, "Advance Payments", hotel.hotelName, period.label,
      ["Payment Date", "Booking Reference", "Guest Name", "Advance Received", "Advance Adjusted", "Remaining Advance", "Status"],
      "No authoritative advance marker exists; payments are not inferred as advances.");
    this.emptySheet(workbook, "Credit Notes & Refunds", hotel.hotelName, period.label,
      ["Date", "Credit Note Number", "Original Invoice Number", "Booking Reference", "Reason", "Credit Amount", "Refund Amount", "Status"],
      "No credit-note or refund records exist in the system.");

    const gst = setup("GST Summary", [
      { header: "Financial Year", key: "fy" }, { header: "SAC Code", key: "sac" }, { header: "GST Rate", key: "rate" },
      { header: "B2B/B2C", key: "supply" }, { header: "Taxable Amount", key: "taxable" }, { header: "CGST", key: "cgst" },
      { header: "SGST", key: "sgst" }, { header: "IGST", key: "igst" }, { header: "Total GST", key: "total" },
    ]);
    for (const row of report.gst) gst.addRow({ ...row, sac: spreadsheetSafeText(row.sac), rate: row.rate / 10000,
      taxable: row.taxable / 100, cgst: row.cgst / 100, sgst: row.sgst / 100, igst: row.igst / 100,
      total: (row.cgst + row.sgst + row.igst) / 100 });
    gst.getColumn(3).numFmt = "0.00%"; this.moneyColumns(gst, [5, 6, 7, 8, 9]); this.totalRow(gst, 5, 9);
    const recon = setup("Monthly Reconciliation", [{ header: "Month", key: "month" }, { header: "Opening Outstanding", key: "opening" }, { header: "Invoiced", key: "invoiced" }, { header: "Collections", key: "collections" }, { header: "Credit Adjustments", key: "credits" }, { header: "Refunds", key: "refunds" }, { header: "Closing Outstanding", key: "closing" }]);
    for (const row of await this.reconciliation(period)) recon.addRow(row); this.moneyColumns(recon, [2, 3, 4, 5, 6, 7]);
    for (const sheet of workbook.worksheets) { sheet.getRow(1).font = { bold: true, size: 14 }; sheet.getRow(2).font = { italic: true }; }
    const out = await workbook.xlsx.writeBuffer();
    await this.audit.record({ action: AuditAction.CaReportDownloaded, outcome: AuditOutcome.Success, sourceIp: actor.sourceIp, actorStaffAccountId: actor.staffAccountId, occurredAt: this.clock.now(), metadata: { reportFrom: period.from, reportTo: period.toInclusive, reportFormat: "xlsx" } });
    return Buffer.from(out);
  }

  private async reconciliation(period: CaReportPeriod) {
    const allInvoices = await this.db.getRepository(IssuedInvoice).find({ order: { invoiceDate: "ASC" } }); const links = await this.db.getRepository(InvoiceBooking).find(); const payments = await this.db.getRepository(Payment).find({ order: { paidAt: "ASC" } });
    const invoiceByBooking = new Map(links.map((l) => [l.bookingId, l.invoiceId])); const rows: any[] = []; let cursor = period.from.slice(0, 7) + "-01";
    while (cursor < period.toExclusive) { const [y, m] = cursor.split("-").map(Number); const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`; const startInstant = kolkataBoundary(cursor); const nextInstant = kolkataBoundary(next);
      const beforeInvoices = allInvoices.filter((i) => i.invoiceDate < cursor); const openingGross = sum(beforeInvoices.map((i) => mu(i.grandTotal))); const beforeIds = new Set(beforeInvoices.map((i) => i.id)); const beforePaid = sum(payments.filter((p) => p.paidAt < startInstant && beforeIds.has(invoiceByBooking.get(p.bookingId) ?? "")).map((p) => mu(p.amount))); const opening = Math.max(openingGross - beforePaid, 0);
      const invoiced = sum(allInvoices.filter((i) => i.invoiceDate >= cursor && i.invoiceDate < next).map((i) => mu(i.grandTotal))); const collections = sum(payments.filter((p) => p.paidAt >= startInstant && p.paidAt < nextInstant && invoiceByBooking.has(p.bookingId)).map((p) => mu(p.amount))); const closing = Math.max(opening + invoiced - collections, 0);
      rows.push({ month: cursor.slice(0, 7), opening: opening / 100, invoiced: invoiced / 100, collections: collections / 100, credits: "", refunds: "", closing: closing / 100 }); cursor = next;
    } return rows;
  }
  private moneyColumns(sheet: ExcelJS.Worksheet, columns: number[]) { for (const column of columns) sheet.getColumn(column).numFmt = "₹#,##0.00"; }
  private totalRow(sheet: ExcelJS.Worksheet, from: number, to: number) { const row = sheet.addRow([]); row.getCell(1).value = "TOTAL"; row.font = { bold: true }; for (let c = from; c <= to; c++) row.getCell(c).value = row.number === 5 ? 0 : { formula: `SUM(${sheet.getColumn(c).letter}5:${sheet.getColumn(c).letter}${row.number - 1})` }; }
  private emptySheet(workbook: ExcelJS.Workbook, name: string, hotel: string, period: string, headers: string[], note: string) { const sheet = workbook.addWorksheet(name); sheet.addRow([spreadsheetSafeText(hotel || "Hotel")]); sheet.addRow([`CA report: ${period}`]); sheet.addRow([`Limitation: ${note}`]); const header = sheet.addRow(headers); header.font = { bold: true }; sheet.views = [{ state: "frozen", ySplit: 4 }]; sheet.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: headers.length } }; headers.forEach((_, i) => sheet.getColumn(i + 1).width = 20); }
}
