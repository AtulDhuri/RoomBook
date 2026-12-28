import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";

import { Guest } from "./guest.entity";
import {
  GUEST_PREFERENCE_CATEGORIES,
  GuestPreferenceCategory,
} from "./guest-preference-validation";

/**
 * Reusable categorized staff-entered note owned by one Guest.
 *
 * Preference detail text is intentionally never copied to Audit_Event
 * metadata. The restrictive Guest foreign key preserves ownership history.
 */
@Entity({ name: "guest_preferences", engine: "InnoDB" })
@Index("IDX_guest_preferences_guest_id", ["guestId"])
export class GuestPreference {
  @PrimaryColumn({ name: "id", type: "char", length: "36" })
  id!: string;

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
    foreignKeyConstraintName: "FK_guest_preferences_guest_id",
  })
  guest!: Guest;

  @Column({
    name: "category",
    type: "enum",
    enum: [...GUEST_PREFERENCE_CATEGORIES],
    nullable: false,
  })
  category!: GuestPreferenceCategory;

  @Column({
    name: "details",
    type: "varchar",
    length: "1000",
    nullable: false,
  })
  details!: string;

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

export { GuestPreference as GuestPreferenceEntity };