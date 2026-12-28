import {
  Column,
  Entity,
  Index,
  PrimaryColumn,
} from "typeorm";

/** Phase 1 staff roles. No other role is valid in the persistence schema. */
export enum StaffRole {
  Admin = "Admin",
  Staff = "Staff",
}

/** Logical account-status values used by staff-account commands. */
export const ACCOUNT_STATUSES = ["active", "deactivated"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

/** Runtime allowlist for role values supplied at the service boundary. */
export const STAFF_ROLES = [StaffRole.Admin, StaffRole.Staff] as const;

@Entity({ name: "staff_accounts", engine: "InnoDB" })
@Index("UQ_staff_accounts_login_identifier", ["loginIdentifier"], {
  unique: true,
})
@Index("IDX_staff_accounts_role_is_active", ["role", "isActive"])
export class StaffAccount {
  @PrimaryColumn({ name: "id", type: "char", length: "36" })
  id!: string;

  @Column({
    name: "login_identifier",
    type: "varchar",
    length: "254",
    nullable: false,
  })
  loginIdentifier!: string;

  @Column({
    name: "login_display",
    type: "varchar",
    length: "254",
    nullable: false,
  })
  loginDisplay!: string;

  @Column({
    name: "display_name",
    type: "varchar",
    length: "120",
    nullable: false,
  })
  displayName!: string;

  @Column({
    name: "password_hash",
    type: "varchar",
    length: "512",
    nullable: false,
  })
  passwordHash!: string;

  @Column({
    name: "role",
    type: "enum",
    enum: StaffRole,
    nullable: false,
  })
  role!: StaffRole;

  @Column({ name: "is_active", type: "boolean", nullable: false })
  isActive!: boolean;

  @Column({
    name: "must_change_password",
    type: "boolean",
    nullable: false,
  })
  mustChangePassword!: boolean;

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

  @Column({
    name: "password_changed_at",
    type: "datetime",
    precision: 3,
    nullable: true,
  })
  passwordChangedAt!: Date | null;
}

export { StaffAccount as StaffAccountEntity };