import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";
import { StaffAccount } from "../staff/staff-account.entity";

export interface InvoiceNightSnapshot {
  stayDate: string;
  amount: string;
  taxable: string;
  tax: string;
  total: string;
  taxRateBasisPoints: number;
}

export interface InvoiceRoomSnapshot {
  bookingId: string;
  bookingReference: string;
  roomNumber: string;
  roomType: string;
  arrivalDate: string;
  departureDate: string;
  chargeLabel: string;
  charge: string;
  nights: InvoiceNightSnapshot[];
}

export interface InvoicePaymentSnapshot {
  paymentId: string;
  bookingId: string;
  paidAt: string;
  method: string;
  amount: string;
  reference: string | null;
}

export interface IssuedInvoiceSnapshot {
  hotel: { name: string; address: string; phone: string; email: string; gstin: string; billNote: string };
  guest: { name: string; phone: string; email: string; address: string; gstin: string };
  rooms: InvoiceRoomSnapshot[];
  payments: InvoicePaymentSnapshot[];
  taxName: string;
  taxIncluded: boolean;
  sac: string;
  limitations: string[];
}

/** Append-only official invoice. No update or delete API exists. */
@Entity({ name: "issued_invoices", engine: "InnoDB" })
@Index("UQ_issued_invoices_number", ["invoiceNumber"], { unique: true })
@Index("IDX_issued_invoices_date_number", ["invoiceDate", "invoiceNumber"])
export class IssuedInvoice {
  @PrimaryColumn({ name: "id", type: "char", length: "36" }) id!: string;
  @Column({ name: "invoice_number", type: "varchar", length: "24" }) invoiceNumber!: string;
  @Column({ name: "financial_year", type: "char", length: "7" }) financialYear!: string;
  @Column({ name: "sequence_number", type: "int", unsigned: true }) sequenceNumber!: number;
  @Column({ name: "invoice_date", type: "date" }) invoiceDate!: string;
  @Column({ name: "status", type: "enum", enum: ["issued"] }) status!: "issued";
  @Column({ name: "issued_at", type: "datetime", precision: 3 }) issuedAt!: Date;
  @Column({ name: "currency_code", type: "char", length: "3" }) currencyCode!: string;
  @Column({ name: "taxable_total", type: "decimal", precision: 12, scale: 2 }) taxableTotal!: string;
  @Column({ name: "cgst_total", type: "decimal", precision: 12, scale: 2 }) cgstTotal!: string;
  @Column({ name: "sgst_total", type: "decimal", precision: 12, scale: 2 }) sgstTotal!: string;
  @Column({ name: "igst_total", type: "decimal", precision: 12, scale: 2, default: "0.00" }) igstTotal!: string;
  @Column({ name: "tax_total", type: "decimal", precision: 12, scale: 2 }) taxTotal!: string;
  @Column({ name: "grand_total", type: "decimal", precision: 12, scale: 2 }) grandTotal!: string;
  @Column({ name: "paid_at_issue", type: "decimal", precision: 12, scale: 2 }) paidAtIssue!: string;
  @Column({ name: "outstanding_at_issue", type: "decimal", precision: 12, scale: 2 }) outstandingAtIssue!: string;
  @Column({ name: "snapshot", type: "json" }) snapshot!: IssuedInvoiceSnapshot;
  @Column({ name: "issued_by_staff_account_id", type: "char", length: "36" }) issuedByStaffAccountId!: string;
  @ManyToOne(() => StaffAccount, { nullable: false, onDelete: "RESTRICT", onUpdate: "RESTRICT" })
  @JoinColumn({
    name: "issued_by_staff_account_id",
    referencedColumnName: "id",
    foreignKeyConstraintName: "FK_issued_invoices_issuer",
  })
  issuedByStaffAccount!: StaffAccount;
}
