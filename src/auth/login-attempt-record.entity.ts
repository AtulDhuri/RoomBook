import {
  Column,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from "typeorm";

@Entity({ name: "login_attempt_records", engine: "InnoDB" })
@Index("IDX_login_attempt_records_login_ip_attempted_at", [
  "normalizedLogin",
  "sourceIp",
  "attemptedAt",
])
@Index("IDX_login_attempt_records_source_ip_attempted_at", [
  "sourceIp",
  "attemptedAt",
])
export class LoginAttemptRecord {
  @PrimaryGeneratedColumn({ type: "bigint", unsigned: true })
  id!: string;

  @Column({
    name: "normalized_login",
    type: "varchar",
    length: "254",
    nullable: false,
  })
  normalizedLogin!: string;

  @Column({
    name: "source_ip",
    type: "varchar",
    length: "45",
    nullable: false,
  })
  sourceIp!: string;

  @Column({
    name: "attempted_at",
    type: "datetime",
    precision: 3,
    nullable: false,
  })
  attemptedAt!: Date;
}

export { LoginAttemptRecord as LoginAttemptRecordEntity };