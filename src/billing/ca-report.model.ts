import { Payment } from "../payments/payment.entity";
import { CaReportPeriod } from "./ca-report";
import { IssuedInvoice } from "./invoice.entity";

export interface SelectedCollection {
  payment: Payment;
  invoice: IssuedInvoice | null;
}

export interface GstSummaryRow {
  fy: string;
  sac: string;
  rate: number;
  supply: string;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
}

export interface CaReportTotals {
  sales: string;
  taxable: string;
  cgst: string;
  sgst: string;
  igst: string;
  collections: string;
  outstanding: string;
  refunds: null;
}

export interface CaReportResult {
  period: CaReportPeriod;
  invoices: IssuedInvoice[];
  selectedCollections: SelectedCollection[];
  gst: GstSummaryRow[];
  outstanding: number[];
  totals: CaReportTotals;
  limitations: string[];
}

export interface ReconciliationRow {
  month: string;
  opening: number;
  invoiced: number;
  collections: number;
  credits: "";
  refunds: "";
  closing: number;
}
