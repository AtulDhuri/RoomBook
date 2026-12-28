import { Column, Entity, PrimaryColumn } from "typeorm";

/**
 * Singleton property-wide settings row.
 *
 * Phase 2 uses one property, one currency, and one business time zone. The
 * migration seeds the only row with id = 1; no settings route exists.
 */
@Entity({ name: "property_settings", engine: "InnoDB" })
export class PropertySettings {
  /** Singleton identifier; the only supported value is 1. */
  @PrimaryColumn({ name: "id", type: "tinyint", nullable: false })
  id!: number;

  @Column({
    name: "currency_code",
    type: "char",
    length: "3",
    nullable: false,
    default: "INR",
  })
  currencyCode!: string;

  @Column({
    name: "business_timezone",
    type: "varchar",
    length: "64",
    nullable: false,
    default: "Asia/Kolkata",
  })
  businessTimezone!: string;

  @Column({
    name: "updated_at",
    type: "datetime",
    precision: 3,
    nullable: false,
  })
  updatedAt!: Date;
}

export { PropertySettings as PropertySettingsEntity };
