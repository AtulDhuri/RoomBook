import { Column, Entity, PrimaryColumn } from "typeorm";

/**
 * Singleton property-wide settings row.
 *
 * Phase 2 uses one property, one currency, and one business time zone. The
 * migration seeds the only row with id = 1. The hotel fields are edited on the
 * Settings page and printed on bills.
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

  @Column({ name: "hotel_name", type: "varchar", length: "120", default: "" })
  hotelName!: string;

  @Column({ name: "hotel_address", type: "varchar", length: "500", default: "" })
  hotelAddress!: string;

  @Column({ name: "hotel_phone", type: "varchar", length: "30", default: "" })
  hotelPhone!: string;

  @Column({ name: "hotel_email", type: "varchar", length: "254", default: "" })
  hotelEmail!: string;

  @Column({ name: "hotel_tax_id", type: "varchar", length: "30", default: "" })
  hotelTaxId!: string;

  @Column({
    name: "accommodation_sac_code",
    type: "varchar",
    length: "6",
    nullable: false,
    default: "996311",
  })
  accommodationSacCode!: string;

  @Column({ name: "bill_note", type: "varchar", length: "300", default: "" })
  billNote!: string;

  @Column({ name: "tax_rule", type: "varchar", length: "300", nullable: true })
  taxRule!: string | null;

  @Column({
    name: "updated_at",
    type: "datetime",
    precision: 3,
    nullable: false,
  })
  updatedAt!: Date;
}

export { PropertySettings as PropertySettingsEntity };
