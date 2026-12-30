import ExcelJS from "exceljs";
import { METHOD_LABELS } from "./bill-model";
import { CaReportResult, ReconciliationRow } from "./ca-report.model";
import { CaReportPeriod, spreadsheetSafeText } from "./ca-report";

interface SheetColumn {
  header: string;
  key: string;
  width?: number;
}

export interface CaReportWorkbookOptions {
  createdAt: Date;
  hotelName: string;
  period: CaReportPeriod;
  reconciliation: ReconciliationRow[];
  report: CaReportResult;
}

const excelDate = (value: string): Date => new Date(`${value}T00:00:00.000Z`);

export class CaReportWorkbookBuilder {
  constructor(private readonly options: CaReportWorkbookOptions) {}

  build(): ExcelJS.Workbook {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Room Booking";
    workbook.created = this.options.createdAt;

    this.addSalesRegister(workbook);
    this.addPaymentCollections(workbook);
    this.addUnavailableSheets(workbook);
    this.addGstSummary(workbook);
    this.addMonthlyReconciliation(workbook);
    this.finalizeSheetStyles(workbook);

    return workbook;
  }

  private addSalesRegister(workbook: ExcelJS.Workbook): void {
    const sheet = this.addDataSheet(workbook, "Sales Register", [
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

    for (const invoice of this.options.report.invoices) {
      const rooms = invoice.snapshot.rooms;
      const rates = [...new Set(rooms.flatMap((room) => room.nights.map((night) => night.taxRateBasisPoints / 100)))];
      sheet.addRow({
        number: spreadsheetSafeText(invoice.invoiceNumber),
        date: excelDate(invoice.invoiceDate),
        booking: spreadsheetSafeText(rooms.map((room) => room.bookingReference).join(", ")),
        guest: spreadsheetSafeText(invoice.snapshot.guest.name),
        gstin: spreadsheetSafeText(invoice.snapshot.guest.gstin),
        room: spreadsheetSafeText(rooms.map((room) => room.roomNumber).join(", ")),
        arrival: rooms.length === 0 ? "" : excelDate(rooms.map((room) => room.arrivalDate).sort()[0]),
        departure:
          rooms.length === 0
            ? ""
            : excelDate(
                rooms
                  .map((room) => room.departureDate)
                  .sort()
                  .at(-1)!,
              ),
        sac: spreadsheetSafeText(invoice.snapshot.sac),
        gross: Number(invoice.grandTotal),
        discount: "",
        taxable: Number(invoice.taxableTotal),
        rate: rates.length === 0 ? "" : rates.map((rate) => `${rate.toFixed(2)}%`).join(", "),
        cgst: Number(invoice.cgstTotal),
        sgst: Number(invoice.sgstTotal),
        igst: Number(invoice.igstTotal),
        total: Number(invoice.grandTotal),
        status: invoice.status === "issued" ? "Issued" : spreadsheetSafeText(invoice.status),
      });
    }

    this.addTotalRow(sheet, 10, 17);
    this.applyMoneyFormat(sheet, [10, 11, 12, 14, 15, 16, 17]);
    for (const column of [2, 7, 8]) {
      sheet.getColumn(column).numFmt = "dd-mmm-yyyy";
    }
  }

  private addPaymentCollections(workbook: ExcelJS.Workbook): void {
    const sheet = this.addDataSheet(workbook, "Payment Collections", [
      { header: "Payment Date", key: "date", width: 22 },
      { header: "Payment Reference", key: "reference", width: 24 },
      { header: "Invoice Number", key: "invoice", width: 22 },
      { header: "Booking Reference", key: "booking", width: 20 },
      { header: "Payment Method", key: "method", width: 18 },
      { header: "Amount", key: "amount" },
      { header: "Payment Status", key: "status", width: 18 },
    ]);

    for (const row of this.options.report.selectedCollections) {
      sheet.addRow({
        date: row.payment.paidAt,
        reference: spreadsheetSafeText(row.payment.externalReference),
        invoice: spreadsheetSafeText(row.invoice?.invoiceNumber ?? ""),
        booking: spreadsheetSafeText(
          row.invoice?.snapshot.rooms.find((room) => room.bookingId === row.payment.bookingId)?.bookingReference ?? "",
        ),
        method: spreadsheetSafeText(METHOD_LABELS[row.payment.method]),
        amount: Number(row.payment.amount),
        status: "Recorded",
      });
    }

    this.addTotalRow(sheet, 6, 6);
    this.applyMoneyFormat(sheet, [6]);
    sheet.getColumn(1).numFmt = "dd-mmm-yyyy hh:mm";
  }

  private addUnavailableSheets(workbook: ExcelJS.Workbook): void {
    this.addUnavailableSheet(
      workbook,
      "Advance Payments",
      [
        "Payment Date",
        "Booking Reference",
        "Guest Name",
        "Advance Received",
        "Advance Adjusted",
        "Remaining Advance",
        "Status",
      ],
      "No authoritative advance marker exists; payments are not inferred as advances.",
    );
    this.addUnavailableSheet(
      workbook,
      "Credit Notes & Refunds",
      [
        "Date",
        "Credit Note Number",
        "Original Invoice Number",
        "Booking Reference",
        "Reason",
        "Credit Amount",
        "Refund Amount",
        "Status",
      ],
      "No credit-note or refund records exist in the system.",
    );
  }

  private addGstSummary(workbook: ExcelJS.Workbook): void {
    const sheet = this.addDataSheet(workbook, "GST Summary", [
      { header: "Financial Year", key: "fy" },
      { header: "SAC Code", key: "sac" },
      { header: "GST Rate", key: "rate" },
      { header: "B2B/B2C", key: "supply" },
      { header: "Taxable Amount", key: "taxable" },
      { header: "CGST", key: "cgst" },
      { header: "SGST", key: "sgst" },
      { header: "IGST", key: "igst" },
      { header: "Total GST", key: "total" },
    ]);

    for (const row of this.options.report.gst) {
      sheet.addRow({
        ...row,
        sac: spreadsheetSafeText(row.sac),
        rate: row.rate / 10000,
        taxable: row.taxable / 100,
        cgst: row.cgst / 100,
        sgst: row.sgst / 100,
        igst: row.igst / 100,
        total: (row.cgst + row.sgst + row.igst) / 100,
      });
    }

    sheet.getColumn(3).numFmt = "0.00%";
    this.applyMoneyFormat(sheet, [5, 6, 7, 8, 9]);
    this.addTotalRow(sheet, 5, 9);
  }

  private addMonthlyReconciliation(workbook: ExcelJS.Workbook): void {
    const sheet = this.addDataSheet(workbook, "Monthly Reconciliation", [
      { header: "Month", key: "month" },
      { header: "Opening Outstanding", key: "opening" },
      { header: "Invoiced", key: "invoiced" },
      { header: "Collections", key: "collections" },
      { header: "Credit Adjustments", key: "credits" },
      { header: "Refunds", key: "refunds" },
      { header: "Closing Outstanding", key: "closing" },
    ]);
    for (const row of this.options.reconciliation) {
      sheet.addRow(row);
    }
    this.applyMoneyFormat(sheet, [2, 3, 4, 5, 6, 7]);
  }

  private addDataSheet(workbook: ExcelJS.Workbook, name: string, columns: SheetColumn[]): ExcelJS.Worksheet {
    const sheet = workbook.addWorksheet(name);
    sheet.addRow([spreadsheetSafeText(this.options.hotelName || "Hotel")]);
    sheet.addRow([`CA report: ${this.options.period.label}`]);
    sheet.addRow([]);
    sheet.columns = columns.map((column) => ({ ...column, width: column.width ?? 18 }));
    const header = sheet.addRow(columns.map((column) => column.header));
    header.font = { bold: true };
    header.eachCell((cell) => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9EAF7" } };
    });
    sheet.views = [{ state: "frozen", ySplit: 4 }];
    sheet.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: columns.length } };
    return sheet;
  }

  private addUnavailableSheet(workbook: ExcelJS.Workbook, name: string, headers: string[], note: string): void {
    const sheet = workbook.addWorksheet(name);
    sheet.addRow([spreadsheetSafeText(this.options.hotelName || "Hotel")]);
    sheet.addRow([`CA report: ${this.options.period.label}`]);
    sheet.addRow([`Limitation: ${note}`]);
    const header = sheet.addRow(headers);
    header.font = { bold: true };
    sheet.views = [{ state: "frozen", ySplit: 4 }];
    sheet.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: headers.length } };
    headers.forEach((_, index) => (sheet.getColumn(index + 1).width = 20));
  }

  private finalizeSheetStyles(workbook: ExcelJS.Workbook): void {
    for (const sheet of workbook.worksheets) {
      sheet.getRow(1).font = { bold: true, size: 14 };
      sheet.getRow(2).font = { italic: true };
    }
  }

  private applyMoneyFormat(sheet: ExcelJS.Worksheet, columns: number[]): void {
    for (const column of columns) {
      sheet.getColumn(column).numFmt = "₹#,##0.00";
    }
  }

  private addTotalRow(sheet: ExcelJS.Worksheet, fromColumn: number, toColumn: number): void {
    const row = sheet.addRow([]);
    row.getCell(1).value = "TOTAL";
    row.font = { bold: true };
    for (let column = fromColumn; column <= toColumn; column += 1) {
      row.getCell(column).value =
        row.number === 5
          ? 0
          : {
              formula: `SUM(${sheet.getColumn(column).letter}5:${sheet.getColumn(column).letter}${row.number - 1})`,
            };
    }
  }
}
