import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";

import { StaffAccount } from "../staff/staff-account.entity";

/** Audit action result. */
export enum AuditOutcome {
  Success = "success",
  Failure = "failure",
}

@Entity({ name: "audit_events", engine: "InnoDB" })
@Index("IDX_audit_events_occurred_at", ["occurredAt"])
@Index("IDX_audit_events_actor_staff_account_id", ["actorStaffAccountId"])
@Index("IDX_audit_events_actor_login_identifier", ["actorLoginIdentifier"])
@Index("IDX_audit_events_action", ["action"])
@Index("IDX_audit_events_outcome", ["outcome"])
@Index("IDX_audit_events_occurred_at_actor_staff_account_id", [
  "occurredAt",
  "actorStaffAccountId",
])
@Index("IDX_audit_events_occurred_at_actor_login_identifier", [
  "occurredAt",
  "actorLoginIdentifier",
])
@Index("IDX_audit_events_occurred_at_action", ["occurredAt", "action"])
@Index("IDX_audit_events_occurred_at_outcome", ["occurredAt", "outcome"])
export class AuditEvent {
  @PrimaryGeneratedColumn({ type: "bigint", unsigned: true })
  id!: string;

  @Column({
    name: "occurred_at",
    type: "datetime",
    precision: 3,
    nullable: false,
  })
  occurredAt!: Date;

  @Column({
    name: "actor_staff_account_id",
    type: "char",
    length: "36",
    nullable: true,
  })
  actorStaffAccountId!: string | null;

  @ManyToOne(() => StaffAccount, {
    nullable: true,
    onDelete: "RESTRICT",
  })
  @JoinColumn({
    name: "actor_staff_account_id",
    referencedColumnName: "id",
    foreignKeyConstraintName: "FK_audit_events_actor_staff_account_id",
  })
  actorStaffAccount!: StaffAccount | null;

  @Column({
    name: "actor_login_identifier",
    type: "varchar",
    length: "254",
    nullable: true,
  })
  actorLoginIdentifier!: string | null;

  @Column({
    name: "source_ip",
    type: "varchar",
    length: "45",
    nullable: false,
  })
  sourceIp!: string;

  @Column({
    name: "action",
    type: "varchar",
    length: "80",
    nullable: false,
  })
  action!: string;

  @Column({
    name: "outcome",
    type: "enum",
    enum: AuditOutcome,
    nullable: false,
  })
  outcome!: AuditOutcome;

  @Column({ name: "metadata", type: "json", nullable: false })
  metadata!: Record<string, unknown>;
}

export { AuditEvent as AuditEventEntity };