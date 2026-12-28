import {
  Column,
  Entity,
  Index,
  PrimaryColumn,
} from "typeorm";

/**
 * Bookable accommodation unit.
 *
 * Phase 2 Room Management owns only this table. No booking, pricing,
 * guest, payment, or policy entity is introduced by this increment.
 */
@Entity({ name: "rooms", engine: "InnoDB" })
@Index("UQ_rooms_room_number", ["roomNumber"], { unique: true })
@Index("IDX_rooms_active_number", ["isActive", "roomNumber"])
export class Room {
  @PrimaryColumn({ name: "id", type: "char", length: "36" })
  id!: string;

  @Column({
    name: "room_number",
    type: "varchar",
    length: "20",
    nullable: false,
  })
  roomNumber!: string;

  @Column({
    name: "room_type",
    type: "varchar",
    length: "60",
    nullable: true,
  })
  roomType!: string | null;

  @Column({
    name: "capacity",
    type: "smallint",
    unsigned: true,
    nullable: false,
  })
  capacity!: number;

  /** Exact DECIMAL(12,2) value; never converted through a binary float. */
  @Column({
    name: "base_nightly_rate",
    type: "decimal",
    precision: 12,
    scale: 2,
    nullable: false,
  })
  baseNightlyRate!: string;

  @Column({ name: "is_active", type: "boolean", nullable: false })
  isActive!: boolean;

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

export { Room as RoomEntity };