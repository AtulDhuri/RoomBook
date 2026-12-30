import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from "typeorm";

import { Booking } from "../bookings/booking.entity";
import { StaffAccount } from "../staff/staff-account.entity";

export const PAYMENT_METHODS = [
  "cash",
  "card_recorded",
  "bank_transfer",
  "other",
  "upi",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/**
 * Append-only internal register entry for money received outside the
 * application and manually recorded by an authenticated staff member.
 *
 * There are no card-data, gateway, hosted-checkout, payment-link, webhook,
 * online-status, or automatic-refund columns. Payment rows are never
 * updated or deleted by the service.
 */
@Entity({ name: "payments", engine: "InnoDB" })
@Index("IDX_payments_booking_paid_at", ["bookingId", "paidAt"])
@Index("UQ_payments_submission_key", ["submissionKey"], { unique: true })
export class Payment {
  @PrimaryColumn({ name: "id", type: "char", length: "36" })
  id!: string;

  @Column({ name: "booking_id", type: "char", length: "36", nullable: false })
  bookingId!: string;

  @ManyToOne(() => Booking, {
    nullable: false,
    onDelete: "RESTRICT",
    onUpdate: "RESTRICT",
  })
  @JoinColumn({
    name: "booking_id",
    referencedColumnName: "id",
    foreignKeyConstraintName: "FK_payments_booking_id",
  })
  booking!: Booking;

  /** Exact DECIMAL(12,2) value; never converted through a binary float. */
  @Column({
    name: "amount",
    type: "decimal",
    precision: 12,
    scale: 2,
    nullable: false,
  })
  amount!: string;

  @Column({
    name: "currency_code",
    type: "char",
    length: "3",
    nullable: false,
  })
  currencyCode!: string;

  @Column({
    name: "method",
    type: "enum",
    enum: [...PAYMENT_METHODS],
    nullable: false,
  })
  method!: PaymentMethod;

  /** Optional non-card receipt or transfer reference; never a gateway id. */
  @Column({
    name: "external_reference",
    type: "varchar",
    length: "120",
    nullable: true,
  })
  externalReference!: string | null;

  /** One-time key of the submitted form. NULL for payments recorded earlier. */
  @Column({
    name: "submission_key",
    type: "char",
    length: "36",
    nullable: true,
  })
  submissionKey!: string | null;

  @Column({
    name: "paid_at",
    type: "datetime",
    precision: 3,
    nullable: false,
  })
  paidAt!: Date;

  @Column({
    name: "received_by_staff_account_id",
    type: "char",
    length: "36",
    nullable: false,
  })
  receivedByStaffAccountId!: string;

  @ManyToOne(() => StaffAccount, {
    nullable: false,
    onDelete: "RESTRICT",
    onUpdate: "RESTRICT",
  })
  @JoinColumn({
    name: "received_by_staff_account_id",
    referencedColumnName: "id",
    foreignKeyConstraintName: "FK_payments_received_by_staff_account_id",
  })
  receivedByStaffAccount!: StaffAccount;

  @Column({
    name: "created_at",
    type: "datetime",
    precision: 3,
    nullable: false,
  })
  createdAt!: Date;
}

export { Payment as PaymentEntity };
