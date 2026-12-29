import { createHmac, randomBytes, randomUUID } from "node:crypto";

import { Inject, Injectable, Logger } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, IsNull, Not, Repository } from "typeorm";

import { AppConfig, SessionTokenLookupKey } from "../config/app-config";
import { APP_CONFIG, SESSION_TOKEN_LOOKUP_KEY } from "../config/config.tokens";
import { StaffRole } from "../staff/staff-account.entity";
import { SessionMode, SessionRecord } from "./session-record.entity";

/** Number of cryptographically random bytes in an opaque session token. */
export const SESSION_TOKEN_BYTES = 32;

/** Most anonymous (sign-in page) sessions kept; the oldest go first. */
export const MAX_ANONYMOUS_SESSIONS = 5000;
const ANONYMOUS_CLEANUP_INTERVAL_MS = 60_000;

/** Number of cryptographically random bytes in a per-session CSRF secret. */
export const SESSION_CSRF_SECRET_BYTES = 32;

/** Canonical base64url length of a 32-byte opaque session token. */
export const SESSION_TOKEN_BASE64URL_LENGTH = 43;

const MAX_REVOCATION_REASON_LENGTH = 40;
const DEFAULT_REVOCATION_REASON = "revoked";
const ROTATION_REVOCATION_REASON = "rotated_on_authentication";

/**
 * Returns true only for the canonical unpadded base64url encoding of exactly
 * 32 random bytes.
 *
 * Cookie parsing and session lookup share this lexical gate so malformed
 * client values are rejected before any database work and cannot be confused
 * with a valid opaque token.
 */
export function isCanonicalSessionToken(rawToken: unknown): rawToken is string {
  if (
    typeof rawToken !== "string" ||
    rawToken.length !== SESSION_TOKEN_BASE64URL_LENGTH ||
    !/^[A-Za-z0-9_-]+$/.test(rawToken)
  ) {
    return false;
  }

  const decoded = Buffer.from(rawToken, "base64url");

  return (
    decoded.length === SESSION_TOKEN_BYTES &&
    decoded.toString("base64url") === rawToken
  );
}

/**
 * Request metadata available to session operations.
 *
 * The session service never persists these values in session rows. They are
 * part of the interface so callers can pass the same request context used by
 * the rest of the authentication boundary.
 */
export interface RequestContext {
  readonly requestId?: string;
  readonly sourceIp?: string;
}

/** Safe account attributes associated with a resolved staff session. */
export interface ResolvedSessionAccount {
  readonly id: string;
  readonly displayName: string;
  readonly role: StaffRole;
  readonly mustChangePassword: boolean;
}

/**
 * Server-side session state returned by resolution.
 *
 * The opaque token and its keyed lookup hash are deliberately absent. The
 * independent CSRF secret is server-side state used only by the CSRF boundary.
 */
export interface ResolvedSession {
  readonly id: string;
  readonly publicTokenId: string;
  readonly csrfSecret: Buffer;
  readonly staffAccountId: string | null;
  readonly account: ResolvedSessionAccount | null;
  readonly mode: SessionMode;
  readonly createdAt: Date;
  readonly lastActivityAt: Date;
  readonly absoluteExpiresAt: Date;
}

/**
 * Result of creating or rotating a session.
 *
 * `rawToken` is the only place the opaque cookie value is exposed. Callers
 * must pass it directly to cookie handling and must never persist or log it.
 */
export interface SessionIssue {
  readonly rawToken: string;
  readonly sessionId: string;
  readonly publicTokenId: string;
  readonly mode: SessionMode;
  readonly session: ResolvedSession;
}

export interface SessionService {
  createAnonymous(context: RequestContext): Promise<SessionIssue>;
  rotateToStaffSession(
    anonymousToken: string,
    accountId: string,
    restricted: boolean,
    context: RequestContext,
    manager?: EntityManager,
  ): Promise<SessionIssue>;
  resolve(rawToken: string, now: Date): Promise<ResolvedSession | null>;
  revokeCurrent(
    sessionId: string,
    context: RequestContext,
    manager?: EntityManager,
  ): Promise<void>;
  revokeAllForAccount(
    accountId: string,
    reason: string,
    manager?: EntityManager,
  ): Promise<void>;
  revokeOtherSessions(
    accountId: string,
    currentSessionId: string,
    reason: string,
    manager?: EntityManager,
  ): Promise<void>;
}

interface NewSessionAttributes {
  readonly staffAccountId: string | null;
  readonly mode: SessionMode;
  readonly now: Date;
}

/**
 * MySQL-backed opaque session persistence.
 *
 * Only the derived Session_Token_Lookup_Key is retained for token hashing.
 * Session rows contain the keyed lookup hash, the separate public token
 * identifier, and the independent CSRF secret; the raw token is never stored.
 */
@Injectable()
export class SessionService implements SessionService {
  private readonly logger = new Logger("SessionService");
  private readonly tokenLookupKey: Buffer;
  private readonly idleTimeoutMs: number;
  private readonly absoluteTimeoutMs: number;
  private nextCleanupAt = 0;

  constructor(
    @InjectRepository(SessionRecord)
    private readonly sessions: Repository<SessionRecord>,
    @Inject(SESSION_TOKEN_LOOKUP_KEY)
    tokenLookupKey: SessionTokenLookupKey,
    @Inject(APP_CONFIG)
    config: AppConfig,
  ) {
    if (
      !Buffer.isBuffer(tokenLookupKey) ||
      tokenLookupKey.length !== SESSION_TOKEN_BYTES
    ) {
      throw new TypeError(
        "The injected session token lookup key must be exactly 32 bytes.",
      );
    }

    const { idleTimeoutSeconds, absoluteTimeoutSeconds } = config.session;

    if (
      !Number.isSafeInteger(idleTimeoutSeconds) ||
      idleTimeoutSeconds <= 0 ||
      !Number.isSafeInteger(absoluteTimeoutSeconds) ||
      absoluteTimeoutSeconds <= 0
    ) {
      throw new TypeError("Session timeout configuration must be positive.");
    }

    // Copy key material so later mutation of the injected buffer cannot alter
    // lookup behavior for the lifetime of this service.
    this.tokenLookupKey = Buffer.from(tokenLookupKey);
    this.idleTimeoutMs = idleTimeoutSeconds * 1000;
    this.absoluteTimeoutMs = absoluteTimeoutSeconds * 1000;
  }

  async createAnonymous(context: RequestContext): Promise<SessionIssue> {
    void context;

    const now = new Date();
    await this.cleanUpAnonymousSessions(now);

    return this.issueSession({
      staffAccountId: null,
      mode: SessionMode.Anonymous,
      now,
    });
  }

  /**
   * Every visit to a sign-in page without a cookie stores a row, so unusable
   * anonymous rows are deleted here, at most once a minute, and their number is
   * capped. Signed-in sessions are not touched. A failed cleanup is retried
   * later and never stops someone from signing in.
   */
  private async cleanUpAnonymousSessions(now: Date): Promise<void> {
    if (now.getTime() < this.nextCleanupAt) {
      return;
    }
    this.nextCleanupAt = now.getTime() + ANONYMOUS_CLEANUP_INTERVAL_MS;

    try {
      // READ COMMITTED takes no gap locks that could block new sessions.
      await this.sessions.manager.transaction("READ COMMITTED", async (manager) => {
        await manager.query(
          `DELETE FROM session_records
           WHERE mode = ? AND (revoked_at IS NOT NULL OR absolute_expires_at <= ? OR last_activity_at <= ?)`,
          [SessionMode.Anonymous, now, new Date(now.getTime() - this.idleTimeoutMs)],
        );
        const [{ total }] = await manager.query(
          "SELECT COUNT(*) AS total FROM session_records WHERE mode = ?",
          [SessionMode.Anonymous],
        );
        // Leave room for the row about to be added.
        const excess = Number(total) - MAX_ANONYMOUS_SESSIONS + 1;
        if (excess > 0) {
          await manager.query(
            "DELETE FROM session_records WHERE mode = ? ORDER BY created_at LIMIT ?",
            [SessionMode.Anonymous, excess],
          );
        }
      });
    } catch {
      this.logger.warn("Anonymous session cleanup failed; it will run again.");
    }
  }

  async rotateToStaffSession(
    anonymousToken: string,
    accountId: string,
    restricted: boolean,
    context: RequestContext,
    manager?: EntityManager,
  ): Promise<SessionIssue> {
    void context;

    const now = new Date();
    const sessionRepository = this.repository(manager);

    // Invalidate the presented pre-authentication session before issuing the
    // replacement. Unknown or malformed tokens have no server state to revoke.
    if (this.isCanonicalRawToken(anonymousToken)) {
      const previous = await sessionRepository.findOne({
        where: { sessionTokenHash: this.hashToken(anonymousToken) },
      });

      if (previous !== null && previous.revokedAt === null) {
        await sessionRepository.update(
          { id: previous.id, revokedAt: IsNull() },
          {
            revokedAt: now,
            revocationReason: ROTATION_REVOCATION_REASON,
          },
        );
      }
    }

    return this.issueSession(
      {
        staffAccountId: accountId,
        mode: restricted ? SessionMode.Restricted : SessionMode.Authenticated,
        now,
      },
      manager,
    );
  }

  async resolve(
    rawToken: string,
    now: Date,
  ): Promise<ResolvedSession | null> {
    if (!this.isCanonicalRawToken(rawToken) || !this.isValidDate(now)) {
      return null;
    }

    const session = await this.sessions.findOne({
      where: { sessionTokenHash: this.hashToken(rawToken) },
      relations: ["staffAccount"],
    });

    if (session === null || !this.isCurrentlyValid(session, now)) {
      return null;
    }

    await this.sessions.update(
      { id: session.id, revokedAt: IsNull() },
      { lastActivityAt: now },
    );

    return this.toResolvedSession(session, now);
  }

  async revokeCurrent(
    sessionId: string,
    context: RequestContext,
    manager?: EntityManager,
  ): Promise<void> {
    void context;

    await this.repository(manager).update(
      { id: sessionId, revokedAt: IsNull() },
      {
        revokedAt: new Date(),
        revocationReason: DEFAULT_REVOCATION_REASON,
      },
    );
  }

  async revokeAllForAccount(
    accountId: string,
    reason: string,
    manager?: EntityManager,
  ): Promise<void> {
    await this.repository(manager).update(
      { staffAccountId: accountId, revokedAt: IsNull() },
      {
        revokedAt: new Date(),
        revocationReason: this.normalizeReason(reason),
      },
    );
  }

  async revokeOtherSessions(
    accountId: string,
    currentSessionId: string,
    reason: string,
    manager?: EntityManager,
  ): Promise<void> {
    await this.repository(manager).update(
      {
        staffAccountId: accountId,
        id: Not(currentSessionId),
        revokedAt: IsNull(),
      },
      {
        revokedAt: new Date(),
        revocationReason: this.normalizeReason(reason),
      },
    );
  }

  private async issueSession(
    attributes: NewSessionAttributes,
    manager?: EntityManager,
  ): Promise<SessionIssue> {
    const rawToken = randomBytes(SESSION_TOKEN_BYTES).toString("base64url");
    const session = new SessionRecord();

    session.id = randomUUID();
    session.sessionTokenHash = this.hashToken(rawToken);
    session.publicTokenId = randomUUID();
    session.csrfSecret = randomBytes(SESSION_CSRF_SECRET_BYTES);
    session.staffAccountId = attributes.staffAccountId;
    session.mode = attributes.mode;
    session.createdAt = attributes.now;
    session.lastActivityAt = attributes.now;
    session.absoluteExpiresAt = new Date(
      attributes.now.getTime() + this.absoluteTimeoutMs,
    );
    session.revokedAt = null;
    session.revocationReason = null;

    await this.repository(manager).save(session);

    return this.toIssue(rawToken, session);
  }

  /**
   * Uses the caller's transaction manager when supplied so session mutations
   * can commit atomically with the account change that requires them.
   */
  private repository(manager?: EntityManager): Repository<SessionRecord> {
    return manager === undefined
      ? this.sessions
      : manager.getRepository(SessionRecord);
  }

  /**
   * Computes the keyed lookup hash. There is deliberately no unkeyed fallback.
   */
  private hashToken(rawToken: string): Buffer {
    return createHmac("sha256", this.tokenLookupKey)
      .update(rawToken, "utf8")
      .digest();
  }

  private isCanonicalRawToken(rawToken: unknown): rawToken is string {
    return isCanonicalSessionToken(rawToken);
  }

  private isValidDate(value: Date): boolean {
    return value instanceof Date && Number.isFinite(value.getTime());
  }

  private isCurrentlyValid(session: SessionRecord, now: Date): boolean {
    if (session.revokedAt !== null) {
      return false;
    }

    if (
      !this.isValidDate(session.lastActivityAt) ||
      !this.isValidDate(session.absoluteExpiresAt)
    ) {
      return false;
    }

    const nowMs = now.getTime();
    const idleDeadlineMs =
      session.lastActivityAt.getTime() + this.idleTimeoutMs;

    if (
      nowMs >= idleDeadlineMs ||
      nowMs >= session.absoluteExpiresAt.getTime()
    ) {
      return false;
    }

    if (session.mode === SessionMode.Anonymous) {
      return session.staffAccountId === null;
    }

    if (
      session.mode !== SessionMode.Authenticated &&
      session.mode !== SessionMode.Restricted
    ) {
      return false;
    }

    return (
      session.staffAccountId !== null &&
      session.staffAccount !== null &&
      session.staffAccount !== undefined &&
      session.staffAccount.isActive === true
    );
  }

  private toIssue(rawToken: string, session: SessionRecord): SessionIssue {
    const resolved = this.toResolvedSession(
      session,
      session.lastActivityAt,
    );

    return {
      rawToken,
      sessionId: session.id,
      publicTokenId: session.publicTokenId,
      mode: session.mode,
      session: resolved,
    };
  }

  private toResolvedSession(
    session: SessionRecord,
    lastActivityAt: Date,
  ): ResolvedSession {
    const account =
      session.staffAccount === null || session.staffAccount === undefined
        ? null
        : {
            id: session.staffAccount.id,
            displayName: session.staffAccount.displayName,
            role: session.staffAccount.role,
            mustChangePassword: session.staffAccount.mustChangePassword,
          };

    return {
      id: session.id,
      publicTokenId: session.publicTokenId,
      csrfSecret: session.csrfSecret,
      staffAccountId: session.staffAccountId,
      account,
      mode: session.mode,
      createdAt: session.createdAt,
      lastActivityAt,
      absoluteExpiresAt: session.absoluteExpiresAt,
    };
  }

  private normalizeReason(reason: string): string {
    const normalized =
      typeof reason === "string" ? reason.trim() : "";

    return (normalized.length > 0 ? normalized : DEFAULT_REVOCATION_REASON).slice(
      0,
      MAX_REVOCATION_REASON_LENGTH,
    );
  }
}