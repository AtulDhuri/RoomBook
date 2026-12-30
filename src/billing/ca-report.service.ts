import { Inject, Injectable } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource, LessThan } from "typeorm";
import { AuditOutcome } from "../audit/audit-event.entity";
import { AuditAction, AuditService } from "../audit/audit.service";
import { formatMinorUnits, parseExactMoney } from "../common/money/exact-money";
import { Payment } from "../payments/payment.entity";
import { PropertySettingsService } from "../property/property-settings.service";
import { SERVER_CLOCK, ServerClock } from "../property/server-clock";
import { CaReportWorkbookBuilder } from "./ca-report-workbook";
import {
  CaReportResult,
  CaReportTotals,
  GstSummaryRow,
  ReconciliationRow,
  SelectedCollection,
} from "./ca-report.model";
import { CaReportPeriod, kolkataBoundary } from "./ca-report";
import { InvoiceBooking } from "./invoice-booking.entity";
import { IssuedInvoice } from "./invoice.entity";

interface BuildSourceRows {
  invoices: IssuedInvoice[];
  allLinks: InvoiceBooking[];
  allInvoices: IssuedInvoice[];
  payments: Payment[];
}

interface InvoiceIndexes {
  invoiceIdByBookingId: Map<string, string>;
  bookingIdsByInvoiceId: Map<string, string[]>;
  invoiceById: Map<string, IssuedInvoice>;
}

interface ReconciliationSourceRows {
  invoices: IssuedInvoice[];
  links: InvoiceBooking[];
  payments: Payment[];
}

const REPORT_LIMITATIONS = [
  "Reports begin with invoices issued after this feature was installed; older bookings are not backfilled.",
  "Legacy invoices issued before SAC configuration may have a blank SAC. Guest GSTIN is unavailable, " +
    "so current supplies are shown as B2C.",
  "The system has no IGST, credit-note, refund, or authoritative advance-payment records. " +
    "IGST remains the stored zero value; unavailable credits, refunds, and advances are left blank or on empty sheets.",
  "Reconciliation covers issued invoices and linked payment records only; " +
    "collections before invoice issuance can affect opening balances.",
];

const minorUnits = (value: string): number => parseExactMoney(value)?.minorUnits ?? 0;
const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

export interface CaReportActor {
  staffAccountId: string;
  sourceIp: string;
}

@Injectable()
export class CaReportService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly settings: PropertySettingsService,
    private readonly audit: AuditService,
    @Inject(SERVER_CLOCK) private readonly clock: ServerClock,
  ) {}

  async build(period: CaReportPeriod): Promise<CaReportResult> {
    const source = await this.loadBuildSourceRows(period);
    const indexes = this.indexInvoices(source.allLinks, source.allInvoices);
    const paidByBookingId = this.sumPaymentsByBooking(source.payments);
    const selectedCollections = this.selectCollections(period, source.payments, indexes);
    const outstanding = this.calculateOutstanding(source.invoices, indexes, paidByBookingId);

    return {
      period,
      invoices: source.invoices,
      selectedCollections,
      gst: this.summarizeGst(source.invoices),
      outstanding,
      totals: this.calculateTotals(source.invoices, selectedCollections, outstanding),
      limitations: [...REPORT_LIMITATIONS],
    };
  }

  async workbook(period: CaReportPeriod, actor: CaReportActor): Promise<Buffer> {
    const report = await this.build(period);
    const hotel = await this.settings.getSettings();
    const reconciliation = await this.reconciliation(period);
    const workbook = new CaReportWorkbookBuilder({
      createdAt: this.clock.now(),
      hotelName: hotel.hotelName,
      period,
      reconciliation,
      report,
    }).build();
    const output = await workbook.xlsx.writeBuffer();

    await this.audit.record({
      action: AuditAction.CaReportDownloaded,
      outcome: AuditOutcome.Success,
      sourceIp: actor.sourceIp,
      actorStaffAccountId: actor.staffAccountId,
      occurredAt: this.clock.now(),
      metadata: { reportFrom: period.from, reportTo: period.toInclusive, reportFormat: "xlsx" },
    });

    return Buffer.from(output);
  }

  private async loadBuildSourceRows(period: CaReportPeriod): Promise<BuildSourceRows> {
    const invoices = await this.db
      .getRepository(IssuedInvoice)
      .createQueryBuilder("invoice")
      .where("invoice.invoiceDate >= :from AND invoice.invoiceDate < :to", {
        from: period.from,
        to: period.toExclusive,
      })
      .orderBy("invoice.invoiceDate", "ASC")
      .addOrderBy("invoice.invoiceNumber", "ASC")
      .getMany();
    const allLinks = await this.db.getRepository(InvoiceBooking).find();
    const allInvoices = await this.db.getRepository(IssuedInvoice).find();
    const payments = await this.db.getRepository(Payment).find({
      where: { paidAt: LessThan(kolkataBoundary(period.toExclusive)) },
      order: { paidAt: "ASC", id: "ASC" },
    });

    return { invoices, allLinks, allInvoices, payments };
  }

  private indexInvoices(allLinks: InvoiceBooking[], allInvoices: IssuedInvoice[]): InvoiceIndexes {
    const invoiceIdByBookingId = new Map(allLinks.map((link) => [link.bookingId, link.invoiceId]));
    const bookingIdsByInvoiceId = new Map<string, string[]>();
    for (const link of allLinks) {
      const bookingIds = bookingIdsByInvoiceId.get(link.invoiceId) ?? [];
      bookingIds.push(link.bookingId);
      bookingIdsByInvoiceId.set(link.invoiceId, bookingIds);
    }

    return {
      invoiceIdByBookingId,
      bookingIdsByInvoiceId,
      invoiceById: new Map(allInvoices.map((invoice) => [invoice.id, invoice])),
    };
  }

  private sumPaymentsByBooking(payments: Payment[]): Map<string, number> {
    const paidByBookingId = new Map<string, number>();
    for (const payment of payments) {
      paidByBookingId.set(
        payment.bookingId,
        (paidByBookingId.get(payment.bookingId) ?? 0) + minorUnits(payment.amount),
      );
    }
    return paidByBookingId;
  }

  private selectCollections(
    period: CaReportPeriod,
    payments: Payment[],
    indexes: InvoiceIndexes,
  ): SelectedCollection[] {
    const periodStart = kolkataBoundary(period.from);
    return payments
      .filter((payment) => payment.paidAt >= periodStart && indexes.invoiceIdByBookingId.has(payment.bookingId))
      .map((payment) => {
        const invoiceId = indexes.invoiceIdByBookingId.get(payment.bookingId)!;
        return { payment, invoice: indexes.invoiceById.get(invoiceId) ?? null };
      });
  }

  private calculateOutstanding(
    invoices: IssuedInvoice[],
    indexes: InvoiceIndexes,
    paidByBookingId: Map<string, number>,
  ): number[] {
    return invoices.map((invoice) => {
      const paid = sum(
        (indexes.bookingIdsByInvoiceId.get(invoice.id) ?? []).map((bookingId) => paidByBookingId.get(bookingId) ?? 0),
      );
      return Math.max(minorUnits(invoice.grandTotal) - paid, 0);
    });
  }

  private summarizeGst(invoices: IssuedInvoice[]): GstSummaryRow[] {
    const summary = new Map<string, GstSummaryRow>();

    for (const invoice of invoices) {
      let detailedTaxable = 0;
      let detailedTax = 0;
      for (const room of invoice.snapshot.rooms) {
        for (const night of room.nights) {
          const taxable = minorUnits(night.taxable);
          const tax = minorUnits(night.tax);
          detailedTaxable += taxable;
          detailedTax += tax;
          this.addGstSummary(summary, invoice, night.taxRateBasisPoints, taxable, tax);
        }
      }

      const remainingTaxable = minorUnits(invoice.taxableTotal) - detailedTaxable;
      const remainingTax = minorUnits(invoice.taxTotal) - detailedTax;
      if (remainingTaxable !== 0 || remainingTax !== 0) {
        // Cancellation/no-show charges have no nightly tax row. Their stored
        // invoice values remain authoritative and are not recalculated.
        this.addGstSummary(summary, invoice, 0, remainingTaxable, remainingTax, minorUnits(invoice.igstTotal));
      }
    }

    return [...summary.values()];
  }

  private addGstSummary(
    summary: Map<string, GstSummaryRow>,
    invoice: IssuedInvoice,
    rate: number,
    taxable: number,
    tax: number,
    igst = 0,
  ): void {
    const supply = invoice.snapshot.guest.gstin ? "B2B" : "B2C";
    const key = `${invoice.financialYear}|${invoice.snapshot.sac}|${rate}|${supply}`;
    const row = summary.get(key) ?? {
      fy: invoice.financialYear,
      sac: invoice.snapshot.sac,
      rate,
      supply,
      taxable: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
    };
    row.taxable += taxable;
    row.cgst += Math.floor(tax / 2);
    row.sgst += tax - Math.floor(tax / 2);
    row.igst += igst;
    summary.set(key, row);
  }

  private calculateTotals(
    invoices: IssuedInvoice[],
    collections: SelectedCollection[],
    outstanding: number[],
  ): CaReportTotals {
    return {
      sales: formatMinorUnits(sum(invoices.map((invoice) => minorUnits(invoice.grandTotal)))),
      taxable: formatMinorUnits(sum(invoices.map((invoice) => minorUnits(invoice.taxableTotal)))),
      cgst: formatMinorUnits(sum(invoices.map((invoice) => minorUnits(invoice.cgstTotal)))),
      sgst: formatMinorUnits(sum(invoices.map((invoice) => minorUnits(invoice.sgstTotal)))),
      igst: formatMinorUnits(sum(invoices.map((invoice) => minorUnits(invoice.igstTotal)))),
      collections: formatMinorUnits(sum(collections.map(({ payment }) => minorUnits(payment.amount)))),
      outstanding: formatMinorUnits(sum(outstanding)),
      refunds: null,
    };
  }

  private async reconciliation(period: CaReportPeriod): Promise<ReconciliationRow[]> {
    const source = await this.loadReconciliationSourceRows();
    const invoiceIdByBookingId = new Map(source.links.map((link) => [link.bookingId, link.invoiceId]));
    const rows: ReconciliationRow[] = [];
    let cursor = `${period.from.slice(0, 7)}-01`;

    while (cursor < period.toExclusive) {
      const next = this.nextMonthStart(cursor);
      rows.push(this.reconcileMonth(cursor, next, source, invoiceIdByBookingId));
      cursor = next;
    }

    return rows;
  }

  private async loadReconciliationSourceRows(): Promise<ReconciliationSourceRows> {
    const invoices = await this.db.getRepository(IssuedInvoice).find({ order: { invoiceDate: "ASC" } });
    const links = await this.db.getRepository(InvoiceBooking).find();
    const payments = await this.db.getRepository(Payment).find({ order: { paidAt: "ASC" } });
    return { invoices, links, payments };
  }

  private reconcileMonth(
    monthStart: string,
    nextMonthStart: string,
    source: ReconciliationSourceRows,
    invoiceIdByBookingId: Map<string, string>,
  ): ReconciliationRow {
    const startInstant = kolkataBoundary(monthStart);
    const nextInstant = kolkataBoundary(nextMonthStart);
    const previousInvoices = source.invoices.filter((invoice) => invoice.invoiceDate < monthStart);
    const previousInvoiceIds = new Set(previousInvoices.map((invoice) => invoice.id));
    const openingGross = sum(previousInvoices.map((invoice) => minorUnits(invoice.grandTotal)));
    const openingPaid = sum(
      source.payments
        .filter(
          (payment) =>
            payment.paidAt < startInstant && previousInvoiceIds.has(invoiceIdByBookingId.get(payment.bookingId) ?? ""),
        )
        .map((payment) => minorUnits(payment.amount)),
    );
    const opening = Math.max(openingGross - openingPaid, 0);
    const invoiced = sum(
      source.invoices
        .filter((invoice) => invoice.invoiceDate >= monthStart && invoice.invoiceDate < nextMonthStart)
        .map((invoice) => minorUnits(invoice.grandTotal)),
    );
    const collections = sum(
      source.payments
        .filter(
          (payment) =>
            payment.paidAt >= startInstant &&
            payment.paidAt < nextInstant &&
            invoiceIdByBookingId.has(payment.bookingId),
        )
        .map((payment) => minorUnits(payment.amount)),
    );
    const closing = Math.max(opening + invoiced - collections, 0);

    return {
      month: monthStart.slice(0, 7),
      opening: opening / 100,
      invoiced: invoiced / 100,
      collections: collections / 100,
      credits: "",
      refunds: "",
      closing: closing / 100,
    };
  }

  private nextMonthStart(monthStart: string): string {
    const [year, month] = monthStart.split("-").map(Number);
    return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
  }
}
