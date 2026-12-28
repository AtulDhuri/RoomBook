import {
  Column,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from "typeorm";

/** Rate-limit bucket dimensions: one login/IP pair or one source IP. */
export enum LoginRateLimitScope {
  AccountIp = "account_ip",
  Ip = "ip",
}

@Entity({ name: "login_rate_limit_buckets", engine: "InnoDB" })
@Index(
  "UQ_login_rate_limit_buckets_scope_scope_key_hash",
  ["scope", "scopeKeyHash"],
  { unique: true },
)
export class LoginRateLimitBucket {
  @PrimaryGeneratedColumn({ type: "bigint", unsigned: true })
  id!: string;

  @Column({
    name: "scope",
    type: "enum",
    enum: LoginRateLimitScope,
    nullable: false,
  })
  scope!: LoginRateLimitScope;

  @Column({
    name: "scope_key_hash",
    type: "binary",
    length: "32",
    nullable: false,
  })
  scopeKeyHash!: Buffer;

  @Column({
    name: "blocked_until",
    type: "datetime",
    precision: 3,
    nullable: true,
  })
  blockedUntil!: Date | null;

  @Column({
    name: "updated_at",
    type: "datetime",
    precision: 3,
    nullable: false,
  })
  updatedAt!: Date;
}

export { LoginRateLimitBucket as LoginRateLimitBucketEntity };