import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from "typeorm";

import { StaffAccount } from "../staff/staff-account.entity";

/** Server-side session permission modes. */
export enum SessionMode {
  Anonymous = "anonymous",
  Authenticated = "authenticated",
  Restricted = "restricted",
}

@Entity({ name: "session_records", engine: "InnoDB" })
@Index("UQ_session_records_session_token_hash", ["sessionTokenHash"], {
  unique: true,
})
@Index("UQ_session_records_public_token_id", ["publicTokenId"], {
  unique: true,
})
@Index("IDX_session_records_staff_account_revoked_at", [
  "staffAccountId",
  "revokedAt",
])
@Index("IDX_session_records_absolute_expires_at", ["absoluteExpiresAt"])
@Index("IDX_session_records_revoked_at", ["revokedAt"])
export class SessionRecord {
  @PrimaryColumn({ name: "id", type: "char", length: "36" })
  id!: string;

  @Column({
    name: "session_token_hash",
    type: "binary",
    length: "32",
    nullable: false,
  })
  sessionTokenHash!: Buffer;

  @Column({
    name: "public_token_id",
    type: "char",
    length: "36",
    nullable: false,
  })
  publicTokenId!: string;

  @Column({
    name: "csrf_secret",
    type: "binary",
    length: "32",
    nullable: false,
  })
  csrfSecret!: Buffer;

  @Column({
    name: "staff_account_id",
    type: "char",
    length: "36",
    nullable: true,
  })
  staffAccountId!: string | null;

  @ManyToOne(() => StaffAccount, {
    nullable: true,
    onDelete: "RESTRICT",
  })
  @JoinColumn({
    name: "staff_account_id",
    referencedColumnName: "id",
    foreignKeyConstraintName: "FK_session_records_staff_account_id",
  })
  staffAccount!: StaffAccount | null;

  @Column({
    name: "mode",
    type: "enum",
    enum: SessionMode,
    nullable: false,
  })
  mode!: SessionMode;

  @Column({
    name: "created_at",
    type: "datetime",
    precision: 3,
    nullable: false,
  })
  createdAt!: Date;

  @Column({
    name: "last_activity_at",
    type: "datetime",
    precision: 3,
    nullable: false,
  })
  lastActivityAt!: Date;

  @Column({
    name: "absolute_expires_at",
    type: "datetime",
    precision: 3,
    nullable: false,
  })
  absoluteExpiresAt!: Date;

  @Column({
    name: "revoked_at",
    type: "datetime",
    precision: 3,
    nullable: true,
  })
  revokedAt!: Date | null;

  @Column({
    name: "revocation_reason",
    type: "varchar",
    length: "40",
    nullable: true,
  })
  revocationReason!: string | null;
}

export { SessionRecord as SessionRecordEntity };