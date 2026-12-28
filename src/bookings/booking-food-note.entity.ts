import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from "typeorm";

import { StaffAccount } from "../staff/staff-account.entity";
import { Booking } from "./booking.entity";

export const FOOD_NOTE_TEXT_MIN_CHARACTERS = 1;
export const FOOD_NOTE_TEXT_MAX_CHARACTERS = 1000;

/**
 * Free-text advance food note for kitchen and front-desk staff, associated
 * with one Booking and optionally one service date inside its Stay_Interval.
 *
 * The note has no billing meaning: there are deliberately no menu item,
 * price, quantity, tax, charge, invoice, or Payment columns, and notes are
 * never part of the accommodation total.
 */
@Entity({ name: "booking_food_notes", engine: "InnoDB" })
@Index("IDX_booking_food_notes_booking_date", ["bookingId", "serviceDate"])
export class BookingFoodNote {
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
    foreignKeyConstraintName: "FK_booking_food_notes_booking_id",
  })
  booking!: Booking;

  /** Optional canonical `YYYY-MM-DD` DATE inside the Stay_Interval. */
  @Column({ name: "service_date", type: "date", nullable: true })
  serviceDate!: string | null;

  @Column({
    name: "note_text",
    type: "varchar",
    length: String(FOOD_NOTE_TEXT_MAX_CHARACTERS),
    nullable: false,
  })
  noteText!: string;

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
    foreignKeyConstraintName:
      "FK_booking_food_notes_created_by_staff_account_id",
  })
  createdByStaffAccount!: StaffAccount;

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

export { BookingFoodNote as FoodOrderNote };
export { BookingFoodNote as BookingFoodNoteEntity };
