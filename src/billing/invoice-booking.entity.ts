import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";
import { Booking } from "../bookings/booking.entity";
import { IssuedInvoice } from "./invoice.entity";

/** Immutable mapping from every billed booking to its official invoice. */
@Entity({ name: "invoice_bookings", engine: "InnoDB" })
@Index("UQ_invoice_bookings_booking", ["bookingId"], { unique: true })
@Index("IDX_invoice_bookings_invoice", ["invoiceId"])
export class InvoiceBooking {
  @PrimaryColumn({ name: "invoice_id", type: "char", length: "36" }) invoiceId!: string;
  @PrimaryColumn({ name: "booking_id", type: "char", length: "36" }) bookingId!: string;
  @ManyToOne(() => IssuedInvoice, { nullable: false, onDelete: "RESTRICT", onUpdate: "RESTRICT" })
  @JoinColumn({
    name: "invoice_id",
    referencedColumnName: "id",
    foreignKeyConstraintName: "FK_invoice_bookings_invoice",
  })
  invoice!: IssuedInvoice;
  @ManyToOne(() => Booking, { nullable: false, onDelete: "RESTRICT", onUpdate: "RESTRICT" })
  @JoinColumn({
    name: "booking_id",
    referencedColumnName: "id",
    foreignKeyConstraintName: "FK_invoice_bookings_booking",
  })
  booking!: Booking;
  @Column({ name: "booking_reference", type: "varchar", length: "24" }) bookingReference!: string;
}
