import { createHash } from "node:crypto";

import { Inject, Injectable, Optional } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource, EntityManager } from "typeorm";

import { AppConfig } from "../config/app-config";
import { APP_CONFIG } from "../config/config.tokens";
import {
  DEADLOCK_ATTEMPTS,
  deadlockBackoff,
  isDeadlockError,
} from "../database/transaction-retry";
import { LoginRateLimitScope } from "./login-rate-limit-bucket.entity";

/** Default pair failures allowed within the rate-limit window. */
export const DEFAULT_ACCOUNT_IP_MAX_FAILURES = 5;

/** Default source-IP failures allowed within the rate-limit window. */
export const DEFAULT_IP_MAX_FAILURES = 20;

/** Default sliding-window and block duration in seconds (15 minutes). */
export const DEFAULT_LOGIN_RATE_LIMIT_WINDOW_SECONDS = 900;

const MILLISECONDS_PER_SECOND = 1000;
const MAX_NORMALIZED_LOGIN_LENGTH = 254;
const MAX_SOURCE_IP_LENGTH = 45;

/** Canonical identity key for one login/IP throttling decision. */
export interface LoginAttemptKey {
  readonly normalizedLogin: string;
  readonly sourceIp: string;
}

/** Input for recording a failed login attempt. */
export interface LoginAttemptCommand extends LoginAttemptKey {}

/**
 * Rate-limit outcome for the caller.
 *
 * Blocked decisions carry only a positive integer Retry-After value. They do
 * not expose account existence, account status, or throttling internals.
 */
export type RateLimitDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly retryAfterSeconds: number };

/** Public service contract from the Login Rate-Limit Component design. */
export interface LoginRateLimitServiceContract {
  checkAndRecordFailure(
    input: LoginAttemptCommand,
  ): Promise<RateLimitDecision>;
  clearAccountIpFailures(
    normalizedLogin: string,
    sourceIp: string,
  ): Promise<void>;
  assertRequestAllowed(input: LoginAttemptKey): Promise<RateLimitDecision>;
}

interface LockedBucket {
  readonly id: string | number;
  readonly blockedUntil: Date | null;
}

interface LockedBucketContext {
  readonly manager: EntityManager;
  readonly normalizedLogin: string;
  readonly sourceIp: string;
  readonly pairBucket: LockedBucket;
  readonly ipBucket: LockedBucket;
  readonly now: Date;
  readonly windowStart: Date;
}

/**
 * Canonicalizes a login identifier using Unicode NFKC, trimming, and
 * locale-independent ASCII lowercase rules.
 *
 * Only ASCII `A` through `Z` are folded. Non-ASCII characters are left as
 * their NFKC-normalized code points rather than being changed by a locale
 * sensitive lowercase operation.
 */
export function canonicalizeLoginIdentifier(login: string): string {
  if (typeof login !== "string") {
    throw new TypeError("Login identifier must be a string.");
  }

  return login
    .normalize("NFKC")
    .trim()
    .replace(/[A-Z]/g, (letter) =>
      String.fromCharCode(letter.charCodeAt(0) + 0x20),
    );
}

/**
 * Canonicalizes the direct peer address supplied by the caller.
 *
 * Phase 1 deliberately does not read or trust X-Forwarded-For. Callers must
 * pass the socket peer address, not a forwarded or otherwise client-selected
 * value.
 */
export function canonicalizeSourceIp(sourceIp: string): string {
  if (typeof sourceIp !== "string") {
    throw new TypeError("Source IP must be a string.");
  }

  return sourceIp.trim().toLowerCase();
}

/**
 * Hashes canonical scope values into the bucket table's BINARY(32) key.
 *
 * Length-prefixing each part makes the encoding unambiguous even when a value
 * contains separators. The scope label is included so pair and IP keys remain
 * distinct even if their canonical values were ever equal.
 */
function hashScopeKey(...parts: readonly string[]): Buffer {
  const hash = createHash("sha256");

  hash.update("room-booking-system/login-rate-limit/v1\u0000", "utf8");

  for (const part of parts) {
    const bytes = Buffer.from(part, "utf8");
    const length = Buffer.alloc(4);

    length.writeUInt32BE(bytes.length, 0);
    hash.update(length);
    hash.update(bytes);
  }

  return hash.digest();
}

function pairScopeKeyHash(
  normalizedLogin: string,
  sourceIp: string,
): Buffer {
  return hashScopeKey(
    LoginRateLimitScope.AccountIp,
    normalizedLogin,
    sourceIp,
  );
}

function ipScopeKeyHash(sourceIp: string): Buffer {
  return hashScopeKey(LoginRateLimitScope.Ip, sourceIp);
}

function positiveOrDefault(value: unknown, fallback: number): number {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0
    ? value
    : fallback;
}

interface LoginRateLimitSettings {
  readonly accountIpMaxFailures: number;
  readonly ipMaxFailures: number;
  readonly windowSeconds: number;
}

/**
 * Reads a positive canonical decimal override for the service-level fallback.
 * Startup validation remains authoritative; this only keeps the service safe
 * when it is exercised without an injected AppConfig.
 */
function readPositiveEnvironment(setting: string): number | undefined {
  const value = process.env[setting];

  if (value === undefined || !/^[1-9][0-9]*$/.test(value)) {
    return undefined;
  }

  const parsed = Number(value);

  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

function resolveSettings(
  config: AppConfig | undefined,
): LoginRateLimitSettings {
  const supplied =
    config?.loginRateLimit ??
    (config as unknown as Partial<LoginRateLimitSettings> | undefined);

  return {
    accountIpMaxFailures: positiveOrDefault(
      supplied?.accountIpMaxFailures,
      readPositiveEnvironment("LOGIN_ACCOUNT_IP_MAX_FAILURES") ??
        DEFAULT_ACCOUNT_IP_MAX_FAILURES,
    ),
    ipMaxFailures: positiveOrDefault(
      supplied?.ipMaxFailures,
      readPositiveEnvironment("LOGIN_IP_MAX_FAILURES") ??
        DEFAULT_IP_MAX_FAILURES,
    ),
    windowSeconds: positiveOrDefault(
      supplied?.windowSeconds,
      readPositiveEnvironment("LOGIN_RATE_LIMIT_WINDOW_SECONDS") ??
        DEFAULT_LOGIN_RATE_LIMIT_WINDOW_SECONDS,
    ),
  };
}

/**
 * Raw MySQL DATETIME values normally arrive as Date instances. Accepting
 * strings as well keeps the service correct for drivers configured with
 * dateStrings enabled; naive database timestamps are interpreted as UTC.
 */
function parseDatabaseDate(value: unknown): Date | null {
  if (value === null || value === undefined) {
    return null;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === "string") {
    const naiveUtc =
      /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value);
    const parsed = new Date(naiveUtc ? `${value.replace(" ", "T")}Z` : value);

    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  if (typeof value === "number") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  return null;
}

function activeBlock(blockedUntil: Date | null, now: Date): Date | null {
  return blockedUntil !== null && blockedUntil.getTime() > now.getTime()
    ? blockedUntil
    : null;
}

function blockedDecision(
  pairBlock: Date | null,
  ipBlock: Date | null,
  now: Date,
): RateLimitDecision {
  const blockingExpiry =
    pairBlock === null
      ? ipBlock
      : ipBlock === null
        ? pairBlock
        : pairBlock.getTime() >= ipBlock.getTime()
          ? pairBlock
          : ipBlock;

  if (blockingExpiry === null) {
    return { allowed: true };
  }

  return {
    allowed: false,
    retryAfterSeconds: Math.max(
      1,
      Math.ceil(
        (blockingExpiry.getTime() - now.getTime()) / MILLISECONDS_PER_SECOND,
      ),
    ),
  };
}

/**
 * MySQL-backed persistent login throttling.
 *
 * Pair and IP bucket rows are locked, and created when missing, in a fixed
 * order (account_ip, then ip) inside one READ COMMITTED transaction. Those rows are stable lock
 * targets, so concurrent failures for a pair or source IP are serialized and
 * cannot overshoot the configured thresholds. Attempt rows provide the
 * sliding-window counts and are pruned opportunistically during login
 * processing; no background cleanup is required.
 */
@Injectable()
export class LoginRateLimitService implements LoginRateLimitServiceContract {
  private readonly accountIpMaxFailures: number;
  private readonly ipMaxFailures: number;
  private readonly windowMilliseconds: number;

  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @Optional()
    @Inject(APP_CONFIG)
    config?: AppConfig,
  ) {
    const settings = resolveSettings(config);

    this.accountIpMaxFailures = settings.accountIpMaxFailures;
    this.ipMaxFailures = settings.ipMaxFailures;
    this.windowMilliseconds =
      settings.windowSeconds * MILLISECONDS_PER_SECOND;
  }

  /**
   * Checks whether a login request may proceed to password verification.
   *
   * This method acquires the same locks as failure recording and pruning, so
   * its decision cannot race a concurrent threshold update for the same pair
   * or source IP. A blocked decision intentionally contains no account
   * information and must be returned before password verification.
   */
  async assertRequestAllowed(
    input: LoginAttemptKey,
  ): Promise<RateLimitDecision> {
    return this.withLockedBuckets(input, async (context) => {
      await this.pruneExpiredAttempts(context);

      return blockedDecision(
        activeBlock(context.pairBucket.blockedUntil, context.now),
        activeBlock(context.ipBucket.blockedUntil, context.now),
        context.now,
      );
    });
  }

  /**
   * Records one failed password verification and updates pair/IP blocks.
   *
   * A request that was already blocked is not recorded again and receives a
   * blocked decision. Otherwise the failure is inserted, sliding-window
   * counts are evaluated, and threshold-reaching buckets are blocked for the
   * configured window. The current failure has already occurred, so the
   * decision is allowed; subsequent requests are rejected by
   * assertRequestAllowed until the block expires.
   */
  async checkAndRecordFailure(
    input: LoginAttemptCommand,
  ): Promise<RateLimitDecision> {
    return this.withLockedBuckets(input, async (context) => {
      await this.pruneExpiredAttempts(context);

      const existingPairBlock = activeBlock(
        context.pairBucket.blockedUntil,
        context.now,
      );
      const existingIpBlock = activeBlock(
        context.ipBucket.blockedUntil,
        context.now,
      );

      if (existingPairBlock !== null || existingIpBlock !== null) {
        return blockedDecision(
          existingPairBlock,
          existingIpBlock,
          context.now,
        );
      }

      await this.insertFailure(context);

      const pairCount = await this.countPairFailures(context);
      const ipCount = await this.countIpFailures(context);
      const blockedUntil = new Date(
        context.now.getTime() + this.windowMilliseconds,
      );

      if (pairCount >= this.accountIpMaxFailures) {
        await this.setBucketBlock(
          context,
          context.pairBucket.id,
          blockedUntil,
        );
      }

      if (ipCount >= this.ipMaxFailures) {
        await this.setBucketBlock(context, context.ipBucket.id, blockedUntil);
      }

      return { allowed: true };
    });
  }

  /**
   * Clears all failures and the block for one normalized login/IP pair after
   * successful authentication.
   *
   * Only the pair bucket is cleared. The source-IP bucket and attempt records
   * for other identifiers remain intact, so a success for one account cannot
   * remove an IP-wide throttle caused by other accounts.
   */
  async clearAccountIpFailures(
    normalizedLogin: string,
    sourceIp: string,
  ): Promise<void> {
    await this.withLockedBuckets(
      { normalizedLogin, sourceIp },
      async (context) => {
        await context.manager.query(
          `DELETE FROM login_attempt_records
           WHERE normalized_login = ? AND source_ip = ?`,
          [context.normalizedLogin, context.sourceIp],
        );

        await context.manager.query(
          `UPDATE login_rate_limit_buckets
           SET blocked_until = NULL, updated_at = ?
           WHERE id = ?`,
          [context.now, context.pairBucket.id],
        );
      },
    );
  }

  private async withLockedBuckets<T>(
    input: LoginAttemptKey,
    operation: (context: LockedBucketContext) => Promise<T>,
  ): Promise<T> {
    const normalizedLogin = canonicalizeLoginIdentifier(input.normalizedLogin);
    const sourceIp = canonicalizeSourceIp(input.sourceIp);

    if (normalizedLogin.length > MAX_NORMALIZED_LOGIN_LENGTH) {
      throw new RangeError("Login identifier exceeds the storage limit.");
    }

    if (sourceIp.length > MAX_SOURCE_IP_LENGTH) {
      throw new RangeError("Source IP exceeds the storage limit.");
    }

    const pairHash = pairScopeKeyHash(normalizedLogin, sourceIp);
    const ipHash = ipScopeKeyHash(sourceIp);

    return this.runInTransaction(async (manager) => {
      const bucketTimestamp = new Date();

      // Fixed acquisition order: pair first, then IP. Every operation uses
      // this order, which prevents pair/IP lock-order deadlocks.
      const pairBucket = await this.lockOrCreateBucket(
        manager,
        LoginRateLimitScope.AccountIp,
        pairHash,
        bucketTimestamp,
      );
      const ipBucket = await this.lockOrCreateBucket(
        manager,
        LoginRateLimitScope.Ip,
        ipHash,
        bucketTimestamp,
      );

      // Read the clock after lock waits so block durations are measured from
      // the serialized operation rather than from before the wait.
      const now = new Date();

      return operation({
        manager,
        normalizedLogin,
        sourceIp,
        pairBucket,
        ipBucket,
        now,
        windowStart: new Date(now.getTime() - this.windowMilliseconds),
      });
    });
  }

  private async runInTransaction<T>(
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        // READ COMMITTED avoids gap locks. Threshold checks stay exact because
        // the bucket row locks serialize every attempt for a pair or address,
        // and each statement then reads the latest committed attempts.
        return await this.dataSource.transaction("READ COMMITTED", work);
      } catch (error) {
        if (attempt >= DEADLOCK_ATTEMPTS || !isDeadlockError(error)) {
          throw error;
        }

        await deadlockBackoff(attempt);
      }
    }
  }

  /**
   * Locks an existing bucket, creating it only when it is missing. Inserting a
   * row that already exists still locks the end of the primary key, which made
   * concurrent sign-ins deadlock. The upsert covers two requests creating the
   * same bucket and takes an exclusive lock, so there is no lock upgrade.
   */
  private async lockOrCreateBucket(
    manager: EntityManager,
    scope: LoginRateLimitScope,
    scopeKeyHash: Buffer,
    now: Date,
  ): Promise<LockedBucket> {
    const existing = await this.lockBucket(manager, scope, scopeKeyHash);

    if (existing !== null) {
      return existing;
    }

    await manager.query(
      `INSERT INTO login_rate_limit_buckets
         (scope, scope_key_hash, blocked_until, updated_at)
       VALUES (?, ?, NULL, ?)
       ON DUPLICATE KEY UPDATE id = id`,
      [scope, scopeKeyHash, now],
    );

    const created = await this.lockBucket(manager, scope, scopeKeyHash);

    if (created === null) {
      throw new Error("Login rate-limit bucket lock target is unavailable.");
    }

    return created;
  }

  private async lockBucket(
    manager: EntityManager,
    scope: LoginRateLimitScope,
    scopeKeyHash: Buffer,
  ): Promise<LockedBucket | null> {
    // The index is forced so that a small table is never scanned, which would
    // wait on other callers' bucket rows.
    const rows = (await manager.query(
      `SELECT id, blocked_until
       FROM login_rate_limit_buckets
         FORCE INDEX (UQ_login_rate_limit_buckets_scope_scope_key_hash)
       WHERE scope = ? AND scope_key_hash = ?
       FOR UPDATE`,
      [scope, scopeKeyHash],
    )) as Array<{ id: string | number; blocked_until: unknown }>;

    if (rows.length === 0) {
      return null;
    }

    return {
      id: rows[0].id,
      blockedUntil: parseDatabaseDate(rows[0].blocked_until),
    };
  }

  private async pruneExpiredAttempts(
    context: LockedBucketContext,
  ): Promise<void> {
    await context.manager.query(
      `DELETE FROM login_attempt_records
       WHERE attempted_at < ?`,
      [context.windowStart],
    );
  }

  private async insertFailure(
    context: LockedBucketContext,
  ): Promise<void> {
    await context.manager.query(
      `INSERT INTO login_attempt_records
         (normalized_login, source_ip, attempted_at)
       VALUES (?, ?, ?)`,
      [context.normalizedLogin, context.sourceIp, context.now],
    );
  }

  private async countPairFailures(
    context: LockedBucketContext,
  ): Promise<number> {
    const rows = (await context.manager.query(
      `SELECT COUNT(*) AS attempt_count
       FROM login_attempt_records
       WHERE normalized_login = ?
         AND source_ip = ?
         AND attempted_at >= ?`,
      [context.normalizedLogin, context.sourceIp, context.windowStart],
    )) as Array<{ attempt_count: number | string }>;

    return Number(rows[0]?.attempt_count ?? 0);
  }

  private async countIpFailures(
    context: LockedBucketContext,
  ): Promise<number> {
    const rows = (await context.manager.query(
      `SELECT COUNT(*) AS attempt_count
       FROM login_attempt_records
       WHERE source_ip = ?
         AND attempted_at >= ?`,
      [context.sourceIp, context.windowStart],
    )) as Array<{ attempt_count: number | string }>;

    return Number(rows[0]?.attempt_count ?? 0);
  }

  private async setBucketBlock(
    context: LockedBucketContext,
    bucketId: string | number,
    blockedUntil: Date,
  ): Promise<void> {
    await context.manager.query(
      `UPDATE login_rate_limit_buckets
       SET blocked_until = ?, updated_at = ?
       WHERE id = ?`,
      [blockedUntil, context.now, bucketId],
    );
  }
}