import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from "typeorm";

import { Booking } from "./booking.entity";

/**
 * Immutable rate snapshot for one Night of a Booking.
 *
 * The composite primary key prevents duplicate Night rows and keeps
 * accommodation-total recalculation deterministic. Rates are exact
 * DECIMAL(12,2) strings; later price changes never rewrite these rows.
 */
@Entity({ name: "booking_nightly_rates", engine: "InnoDB" })
export class BookingNightlyRate {
  @PrimaryColumn({ name: "booking_id", type: "char", length: "36" })
  bookingId!: string;

  @ManyToOne(() => Booking, {
    nullable: false,
    onDelete: "RESTRICT",
    onUpdate: "RESTRICT",
  })
  @JoinColumn({
    name: "booking_id",
    referencedColumnName: "id",
    foreignKeyConstraintName: "FK_booking_nightly_rates_booking_id",
  })
  booking!: Booking;

  /** Night date, stored as a canonical DATE string. */
  @PrimaryColumn({ name: "stay_date", type: "date" })
  stayDate!: string;

  /** Exact DECIMAL(12,2) value; never converted through a binary float. */
  @Column({
    name: "nightly_rate",
    type: "decimal",
    precision: 12,
    scale: 2,
    nullable: false,
  })
  nightlyRate!: string;
}

export { BookingNightlyRate as BookingNightlyRateEntity };
