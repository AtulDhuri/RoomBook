import { Column, Entity, Index, PrimaryColumn } from "typeorm";

/**
 * Administrator-configurable whole-day cancellation rule.
 *
 * Phase 2 cancellation-policy administration owns only this table. Booking
 * snapshots are deliberately not created here; a later Booking increment
 * copies the selected policy's values into the Booking's own snapshot.
 */
@Entity({ name: "cancellation_policies", engine: "InnoDB" })
@Index("IDX_cancellation_policies_active_default", [
  "isActive",
  "isDefault",
])
export class CancellationPolicy {
  @PrimaryColumn({ name: "id", type: "char", length: "36" })
  id!: string;

  @Column({
    name: "name",
    type: "varchar",
    length: "80",
    nullable: false,
  })
  name!: string;

  @Column({
    name: "cutoff_days",
    type: "smallint",
    unsigned: true,
    nullable: false,
  })
  cutoffDays!: number;

  @Column({
    name: "late_charge_type",
    type: "enum",
    enum: ["none", "fixed", "percent"],
    nullable: false,
  })
  lateChargeType!: "none" | "fixed" | "percent";

  /** Exact DECIMAL(12,2) value; never converted through a binary float. */
  @Column({
    name: "late_charge_value",
    type: "decimal",
    precision: 12,
    scale: 2,
    nullable: false,
  })
  lateChargeValue!: string;

  @Column({ name: "is_default", type: "boolean", nullable: false })
  isDefault!: boolean;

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

export { CancellationPolicy as CancellationPolicyEntity };