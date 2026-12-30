import { Column, Entity, Index, PrimaryColumn } from "typeorm";

/**
 * Guest contact record.
 *
 * Guest Management owns only this table. Guests are deactivated rather than
 * deleted so historical references remain intact. Contact and identity
 * values are never written to Audit_Event metadata.
 */
@Entity({ name: "guests", engine: "InnoDB" })
@Index("IDX_guests_active_name", ["isActive", "fullName"])
export class Guest {
  @PrimaryColumn({ name: "id", type: "char", length: "36" })
  id!: string;

  @Column({
    name: "full_name",
    type: "varchar",
    length: "120",
    nullable: false,
  })
  fullName!: string;

  @Column({
    name: "phone",
    type: "varchar",
    length: "30",
    nullable: true,
  })
  phone!: string | null;

  @Column({
    name: "email",
    type: "varchar",
    length: "254",
    nullable: true,
  })
  email!: string | null;

  @Column({
    name: "address",
    type: "varchar",
    length: "500",
    nullable: true,
  })
  address!: string | null;

  @Column({
    name: "identity_reference",
    type: "varchar",
    length: "120",
    nullable: true,
  })
  identityReference!: string | null;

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

export { Guest as GuestEntity };
