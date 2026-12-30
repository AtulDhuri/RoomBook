import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from "typeorm";

import { CancellationPolicy } from "../cancellation-policies/cancellation-policy.entity";
import { Guest } from "../guests/guest.entity";
import { Room } from "../rooms/room.entity";
import { StaffAccount } from "../staff/staff-account.entity";

export const BOOKING_STATUSES = [
  "confirmed",
  "checked_in",
  "checked_out",
  "cancelled",
  "no_show",
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const CANCELLATION_CHARGE_TYPES = [
  "none",
  "fixed",
  "percent",
] as const;
export type CancellationChargeType =
  (typeof CANCELLATION_CHARGE_TYPES)[number];

/** Statuses that occupy Room inventory for an overlapping Stay_Interval. */
export const INVENTORY_OCCUPYING_BOOKING_STATUSES = [
  "confirmed",
  "checked_in",
] as const satisfies readonly BookingStatus[];

/**
 * One Guest's reserved Room for one half-open Stay_Interval.
 *
 * DATE values remain canonical `YYYY-MM-DD` strings and DECIMAL values
 * remain exact decimal strings. Booking references, policy snapshots,
 * night snapshots, and status transitions are written only by later
 * booking-service increments.
 */
@Entity({ name: "bookings", engine: "InnoDB" })
@Index("UQ_bookings_booking_reference", ["bookingReference"], { unique: true })
@Index("IDX_bookings_room_status_dates", [
  "roomId",
  "status",
  "arrivalDate",
  "departureDate",
])
@Index("IDX_bookings_guest_arrival", ["guestId", "arrivalDate"])
@Index("IDX_bookings_status_arrival", ["status", "arrivalDate"])
@Index("IDX_bookings_created_by", ["createdByStaffAccountId"])
export class Booking {
  @PrimaryColumn({ name: "id", type: "char", length: "36" })
  id!: string;

  @Column({
    name: "booking_reference",
    type: "varchar",
    length: "24",
    nullable: false,
  })
  bookingReference!: string;

  @Column({ name: "guest_id", type: "char", length: "36", nullable: false })
  guestId!: string;

  @ManyToOne(() => Guest, {
    nullable: false,
    onDelete: "RESTRICT",
    onUpdate: "RESTRICT",
  })
  @JoinColumn({
    name: "guest_id",
    referencedColumnName: "id",
    foreignKeyConstraintName: "FK_bookings_guest_id",
  })
  guest!: Guest;

  @Column({ name: "room_id", type: "char", length: "36", nullable: false })
  roomId!: string;

  @ManyToOne(() => Room, {
    nullable: false,
    onDelete: "RESTRICT",
    onUpdate: "RESTRICT",
  })
  @JoinColumn({
    name: "room_id",
    referencedColumnName: "id",
    foreignKeyConstraintName: "FK_bookings_room_id",
  })
  room!: Room;

  /** Inclusive arrival, stored as a canonical DATE string. */
  @Column({ name: "arrival_date", type: "date", nullable: false })
  arrivalDate!: string;

  /** Exclusive departure, stored as a canonical DATE string. */
  @Column({ name: "departure_date", type: "date", nullable: false })
  departureDate!: string;

  @Column({
    name: "adult_count",
    type: "smallint",
    unsigned: true,
    nullable: false,
  })
  adultCount!: number;

  @Column({
    name: "child_count",
    type: "smallint",
    unsigned: true,
    nullable: false,
  })
  childCount!: number;

  @Column({
    name: "status",
    type: "enum",
    enum: [...BOOKING_STATUSES],
    nullable: false,
  })
  status!: BookingStatus;

  @Column({
    name: "currency_code",
    type: "char",
    length: "3",
    nullable: false,
  })
  currencyCode!: string;

  /** Exact DECIMAL(12,2) value; never converted through a binary float. */
  @Column({
    name: "accommodation_total",
    type: "decimal",
    precision: 12,
    scale: 2,
    nullable: false,
  })
  accommodationTotal!: string;

  /** Price per night agreed with the guest; NULL means standard prices. */
  @Column({
    name: "agreed_nightly_rate",
    type: "decimal",
    precision: 12,
    scale: 2,
    nullable: true,
  })
  agreedNightlyRate!: string | null;

  @Column({
    name: "cancellation_policy_id",
    type: "char",
    length: "36",
    nullable: true,
  })
  cancellationPolicyId!: string | null;

  @ManyToOne(() => CancellationPolicy, {
    nullable: true,
    onDelete: "RESTRICT",
    onUpdate: "RESTRICT",
  })
  @JoinColumn({
    name: "cancellation_policy_id",
    referencedColumnName: "id",
    foreignKeyConstraintName: "FK_bookings_cancellation_policy_id",
  })
  cancellationPolicy!: CancellationPolicy | null;

  @Column({
    name: "cancellation_policy_name",
    type: "varchar",
    length: "80",
    nullable: false,
  })
  cancellationPolicyName!: string;

  @Column({
    name: "cancellation_cutoff_days",
    type: "smallint",
    unsigned: true,
    nullable: false,
  })
  cancellationCutoffDays!: number;

  @Column({
    name: "cancellation_charge_type",
    type: "enum",
    enum: [...CANCELLATION_CHARGE_TYPES],
    nullable: false,
  })
  cancellationChargeType!: CancellationChargeType;

  /** Exact DECIMAL(12,2) value; never converted through a binary float. */
  @Column({
    name: "cancellation_charge_value",
    type: "decimal",
    precision: 12,
    scale: 2,
    nullable: false,
  })
  cancellationChargeValue!: string;

  /** Exact DECIMAL(12,2) value; null until cancellation or no-show. */
  @Column({
    name: "assessed_cancellation_charge",
    type: "decimal",
    precision: 12,
    scale: 2,
    nullable: true,
  })
  assessedCancellationCharge!: string | null;

  /** Copy of the tax rule at booking time; `accommodationTotal` includes it. */
  @Column({ name: "tax_rule", type: "varchar", length: "300", nullable: true })
  taxRule!: string | null;

  @Column({
    name: "booked_at",
    type: "datetime",
    precision: 3,
    nullable: false,
  })
  bookedAt!: Date;

  @Column({
    name: "checked_in_at",
    type: "datetime",
    precision: 3,
    nullable: true,
  })
  checkedInAt!: Date | null;

  @Column({
    name: "checked_out_at",
    type: "datetime",
    precision: 3,
    nullable: true,
  })
  checkedOutAt!: Date | null;

  @Column({
    name: "cancelled_at",
    type: "datetime",
    precision: 3,
    nullable: true,
  })
  cancelledAt!: Date | null;

  @Column({
    name: "no_show_at",
    type: "datetime",
    precision: 3,
    nullable: true,
  })
  noShowAt!: Date | null;

  @Column({
    name: "created_by_staff_account_id",
    type: "char",
    length: "36",
    nullable: false,
  })
  createdByStaffAccountId!: string;

  @ManyToOne(() => StaffAccount, {
    nullable: false,
    onDelete: "RESTRICT",
    onUpdate: "RESTRICT",
  })
  @JoinColumn({
    name: "created_by_staff_account_id",
    referencedColumnName: "id",
    foreignKeyConstraintName: "FK_bookings_created_by_staff_account_id",
  })
  createdByStaffAccount!: StaffAccount;

  @Column({
    name: "updated_by_staff_account_id",
    type: "char",
    length: "36",
    nullable: false,
  })
  updatedByStaffAccountId!: string;

  @ManyToOne(() => StaffAccount, {
    nullable: false,
    onDelete: "RESTRICT",
    onUpdate: "RESTRICT",
  })
  @JoinColumn({
    name: "updated_by_staff_account_id",
    referencedColumnName: "id",
    foreignKeyConstraintName: "FK_bookings_updated_by_staff_account_id",
  })
  updatedByStaffAccount!: StaffAccount;

  @Column({
    name: "created_at",
    type: "datetime",
    precision: 3,
    nullable: false,
  })
  createdAt!: Date;

  @Column({
    name: "updated_at",
    type: "datetime",
    precision: 3,
    nullable: false,
  })
  updatedAt!: Date;
}

export { Booking as BookingEntity };
