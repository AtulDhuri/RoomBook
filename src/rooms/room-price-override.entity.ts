import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from "typeorm";

import { Room } from "./room.entity";

/**
 * Administrator-defined nightly rate for one Room over the half-open date
 * range [startDate, endDate).
 *
 * Dates are canonical `YYYY-MM-DD` strings and the rate is an exact
 * DECIMAL(12,2) string. Overrides are independent of Booking snapshots, so
 * later price changes never rewrite an existing Booking_Night_Rate.
 */
@Entity({ name: "room_price_overrides", engine: "InnoDB" })
@Index("IDX_room_price_overrides_room_dates", [
  "roomId",
  "startDate",
  "endDate",
])
export class RoomPriceOverride {
  @PrimaryColumn({ name: "id", type: "char", length: "36" })
  id!: string;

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
    foreignKeyConstraintName: "FK_room_price_overrides_room_id",
  })
  room!: Room;

  /** Inclusive first Night, stored as a canonical DATE string. */
  @Column({ name: "start_date", type: "date", nullable: false })
  startDate!: string;

  /** Exclusive end date, stored as a canonical DATE string. */
  @Column({ name: "end_date", type: "date", nullable: false })
  endDate!: string;

  /** Exact DECIMAL(12,2) value; never converted through a binary float. */
  @Column({
    name: "nightly_rate",
    type: "decimal",
    precision: 12,
    scale: 2,
    nullable: false,
  })
  nightlyRate!: string;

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

export { RoomPriceOverride as RoomPriceOverrideEntity };