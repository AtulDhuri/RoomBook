import { Injectable } from "@nestjs/common";
import { InjectDataSource, InjectRepository } from "@nestjs/typeorm";
import { DataSource, Repository } from "typeorm";

import { AuditAction, AuditService } from "../audit/audit.service";
import { AuditOutcome } from "../audit/audit-event.entity";
import { StaffAccount, StaffRole } from "../staff/staff-account.entity";
import { CsrfService } from "./csrf.service";
import {
  canonicalizeLoginIdentifier,
  canonicalizeSourceIp,
  LoginRateLimitService,
} from "./login-rate-limit.service";
import { PasswordService } from "./password.service";
import { SessionMode, SessionRecord } from "./session-record.entity";
import {
  RequestContext,
  SessionIssue,
  SessionService,
} from "./session.service";

/** Pre-authentication state and credentials supplied to login. */
export interface LoginCommand {
  readonly loginIdentifier: string;
  readonly password: string;
  /**
   * Role the sign-in screen is for. An otherwise valid account with another
   * role is treated exactly like a wrong password.
   */
  readonly requiredRole: StaffRole;
  /**
   * Opaque token of the anonymous session used to render the login form.
   * Successful authentication revokes it before issuing the staff session.
   */
  readonly anonymousToken?: string | null;
}

/** Authenticated password-change input. */
export interface PasswordChangeCommand {
  readonly accountId: string;
  readonly sessionId: string;
  readonly currentPassword: string;
  readonly newPassword: string;
  /**
   * Opaque token of the current session, when available. It lets a restricted
   * session be revoked as part of the rotation to a full session.
   */
  readonly currentSessionToken?: string | null;
  /** Server-resolved mode of the current session. */
  readonly sessionMode?: SessionMode;
  /** Convenience alias for callers that only know the restricted flag. */
  readonly restricted?: boolean;
}

/** Optional actor information for logout audit attribution. */
export interface LogoutActor {
  readonly staffAccountId?: string | null;
  readonly loginIdentifier?: string | null;
}

/**
 * Login outcome for the controller boundary.
 *
 * `invalidCredentials` is identical for unknown accounts, wrong passwords,
 * and deactivated accounts so the controller can return one generic HTTP 401
 * without disclosing account state. Session material is present only on
 * successful outcomes.
 */
export type LoginResult =
  | {
      readonly status: "authenticated";
      readonly accountId: string;
      readonly session: SessionIssue;
      readonly csrfToken: string;
    }
  | {
      readonly status: "passwordChangeRequired";
      readonly accountId: string;
      readonly session: SessionIssue;
      readonly csrfToken: string;
    }
  | {
      readonly status: "invalidCredentials";
    }
  | {
      readonly status: "rateLimited";
      readonly retryAfterSeconds: number;
    };

/**
 * Password-change outcome.
 *
 * A restricted session is replaced by a full session, so the caller receives
 * the new session and its CSRF token. A full session remains valid and only
 * other sessions are revoked, leaving `session` null.
 */
export interface PasswordChangeResult {
  readonly session: SessionIssue | null;
  readonly csrfToken: string | null;
  readonly replacedRestrictedSession: boolean;
}

/** Safe failure for a wrong current password. Maps to HTTP 400. */
export class InvalidCurrentPasswordError extends Error {
  readonly code = "INVALID_CURRENT_PASSWORD";

  constructor() {
    super("The current password is incorrect.");
    this.name = "InvalidCurrentPasswordError";
  }
}

/**
 * Safe failure for a password change that cannot be authorized.
 *
 * The message deliberately does not distinguish a missing account from a
 * deactivated one.
 */
export class PasswordChangeNotPermittedError extends Error {
  readonly code = "PASSWORD_CHANGE_NOT_PERMITTED";

  constructor() {
    super("The password cannot be changed for this account.");
    this.name = "PasswordChangeNotPermittedError";
  }
}

export interface AuthService {
  login(input: LoginCommand, context: RequestContext): Promise<LoginResult>;
  logout(
    sessionId: string,
    context: RequestContext,
    actor?: LogoutActor,
  ): Promise<void>;
  changePassword(
    input: PasswordChangeCommand,
    context: RequestContext,
  ): Promise<PasswordChangeResult>;
}

const UNKNOWN_LOGIN_IDENTIFIER = "(unknown)";
const UNKNOWN_SOURCE_IP = "unknown";
const PASSWORD_CHANGE_REVOCATION_REASON = "password_changed";

/**
 * Coordinates authentication, session rotation, throttling, and audit.
 *
 * Login failures are intentionally indistinguishable: unknown identifiers
 * perform dummy Argon2id verification, deactivated accounts complete normal
 * verification, and both return `invalidCredentials` without account-status
 * details. Successful authentication clears pair failures, revokes the
 * pre-authentication session, and issues a distinct staff session and CSRF
 * token.
 */
@Injectable()
export class AuthService implements AuthService {
  constructor(
    @InjectRepository(StaffAccount)
    private readonly staffAccounts: Repository<StaffAccount>,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly loginRateLimit: LoginRateLimitService,
    private readonly audit: AuditService,
    private readonly csrf: CsrfService,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  async login(
    input: LoginCommand,
    context: RequestContext,
  ): Promise<LoginResult> {
    const normalizedLogin = this.normalizeLogin(input.loginIdentifier);
    const sourceIp = this.sourceIp(context);

    // Throttled requests stop here: no account lookup, password verification,
    // or account-status disclosure occurs.
    const gate = await this.loginRateLimit.assertRequestAllowed({
      normalizedLogin,
      sourceIp,
    });

    if (!gate.allowed) {
      await this.recordRateLimitAudit(normalizedLogin, sourceIp);

      return {
        status: "rateLimited",
        retryAfterSeconds: gate.retryAfterSeconds,
      };
    }

    const account = await this.staffAccounts.findOne({
      where: { loginIdentifier: normalizedLogin },
    });

    // Unknown identifiers still perform equivalent Argon2id work. The result
    // is ignored, so the dummy path can never authenticate.
    let passwordMatches = false;

    if (account === null) {
      await this.passwords.verifyDummy(input.password);
    } else {
      passwordMatches = await this.passwords.verify(
        account.passwordHash,
        input.password,
      );
    }

    if (
      account === null ||
      !passwordMatches ||
      account.isActive !== true ||
      // Checked only after password verification so a role mismatch has the
      // same timing, throttling, and audit result as a wrong password.
      account.role !== input.requiredRole
    ) {
      const failureDecision = await this.loginRateLimit.checkAndRecordFailure(
        { normalizedLogin, sourceIp },
      );

      await this.audit.record({
        action: AuditAction.LoginFailure,
        outcome: AuditOutcome.Failure,
        sourceIp,
        actorStaffAccountId: account?.id ?? null,
        actorLoginIdentifier: this.auditLoginIdentifier(normalizedLogin),
      });

      if (!failureDecision.allowed) {
        return {
          status: "rateLimited",
          retryAfterSeconds: failureDecision.retryAfterSeconds,
        };
      }

      return { status: "invalidCredentials" };
    }

    // Success clears only this login/IP pair; IP-wide records for other
    // identifiers remain intact.
    await this.loginRateLimit.clearAccountIpFailures(
      normalizedLogin,
      sourceIp,
    );

    const restricted = account.mustChangePassword === true;
    const session = await this.sessions.rotateToStaffSession(
      typeof input.anonymousToken === "string" ? input.anonymousToken : "",
      account.id,
      restricted,
      context,
    );
    const csrfToken = this.csrf.createToken(session.session);

    await this.audit.record({
      action: AuditAction.LoginSuccess,
      outcome: AuditOutcome.Success,
      sourceIp,
      actorStaffAccountId: account.id,
      actorLoginIdentifier: account.loginIdentifier,
    });

    if (restricted) {
      return {
        status: "passwordChangeRequired",
        accountId: account.id,
        session,
        csrfToken,
      };
    }

    return {
      status: "authenticated",
      accountId: account.id,
      session,
      csrfToken,
    };
  }

  async logout(
    sessionId: string,
    context: RequestContext,
    actor?: LogoutActor,
  ): Promise<void> {
    const sourceIp = this.sourceIp(context);

    // The design's logout contract carries the session identifier. Resolve
    // its account before revocation so the audit event retains an actor even
    // when the caller supplies only the session id.
    const session = await this.dataSource.getRepository(SessionRecord).findOne({
      where: { id: sessionId },
      relations: ["staffAccount"],
    });

    await this.sessions.revokeCurrent(sessionId, context);

    const actorStaffAccountId =
      actor?.staffAccountId ?? session?.staffAccountId ?? null;
    const actorLoginIdentifier =
      actor?.loginIdentifier ??
      session?.staffAccount?.loginIdentifier ??
      null;

    if (
      actorStaffAccountId === null &&
      (actorLoginIdentifier === null ||
        actorLoginIdentifier.trim().length === 0)
    ) {
      // Anonymous or already-removed sessions have no staff actor. The
      // revocation above is still idempotent.
      return;
    }

    await this.audit.record({
      action: AuditAction.Logout,
      outcome: AuditOutcome.Success,
      sourceIp,
      actorStaffAccountId,
      actorLoginIdentifier,
    });
  }

  async changePassword(
    input: PasswordChangeCommand,
    context: RequestContext,
  ): Promise<PasswordChangeResult> {
    const sourceIp = this.sourceIp(context);
    const account = await this.staffAccounts.findOne({
      where: { id: input.accountId },
    });

    if (account === null || account.isActive !== true) {
      throw new PasswordChangeNotPermittedError();
    }

    const currentPasswordMatches = await this.passwords.verify(
      account.passwordHash,
      input.currentPassword,
    );

    if (!currentPasswordMatches) {
      // No credential or session write occurs on this path.
      await this.audit.record({
        action: AuditAction.PasswordChangeFailure,
        outcome: AuditOutcome.Failure,
        sourceIp,
        actorStaffAccountId: account.id,
        actorLoginIdentifier: account.loginIdentifier,
      });

      throw new InvalidCurrentPasswordError();
    }

    // Argon2id work happens before the short database transaction so the
    // account row is not locked while the replacement is hashed.
    let replacementHash: string;

    try {
      replacementHash = await this.passwords.hash(input.newPassword);
    } catch (error) {
      await this.audit.record({
        action: AuditAction.PasswordChangeFailure,
        outcome: AuditOutcome.Failure,
        sourceIp,
        actorStaffAccountId: account.id,
        actorLoginIdentifier: account.loginIdentifier,
      });

      throw error;
    }

    const restricted = this.isRestrictedSession(input, account);
    const changedAt = new Date();

    const transactionResult = await this.dataSource.transaction(
      async (manager) => {
        await manager.update(
          StaffAccount,
          { id: account.id },
          {
            passwordHash: replacementHash,
            mustChangePassword: false,
            passwordChangedAt: changedAt,
            updatedAt: changedAt,
          },
        );

        let replacementSession: SessionIssue | null = null;

        if (restricted) {
          // Rotating with a non-canonical placeholder is intentional when
          // the caller has no raw token: the old restricted row is then
          // revoked by revokeOtherSessions because its id differs from the
          // new full session's id.
          replacementSession = await this.sessions.rotateToStaffSession(
            typeof input.currentSessionToken === "string"
              ? input.currentSessionToken
              : "",
            account.id,
            false,
            context,
            manager,
          );

          await this.sessions.revokeOtherSessions(
            account.id,
            replacementSession.sessionId,
            PASSWORD_CHANGE_REVOCATION_REASON,
            manager,
          );
        } else {
          await this.sessions.revokeOtherSessions(
            account.id,
            input.sessionId,
            PASSWORD_CHANGE_REVOCATION_REASON,
            manager,
          );
        }

        await this.audit.record(
          {
            action: AuditAction.PasswordChangeSuccess,
            outcome: AuditOutcome.Success,
            sourceIp,
            actorStaffAccountId: account.id,
            actorLoginIdentifier: account.loginIdentifier,
            occurredAt: changedAt,
            metadata: {
              changedFields: ["password", "mustChangePassword"],
            },
          },
          manager,
        );

        return { replacementSession, restricted };
      },
    );

    const csrfToken =
      transactionResult.replacementSession === null
        ? null
        : this.csrf.createToken(transactionResult.replacementSession.session);

    return {
      session: transactionResult.replacementSession,
      csrfToken,
      replacedRestrictedSession: transactionResult.restricted,
    };
  }

  private normalizeLogin(loginIdentifier: string): string {
    return canonicalizeLoginIdentifier(
      typeof loginIdentifier === "string" ? loginIdentifier : "",
    );
  }

  private sourceIp(context: RequestContext): string {
    const supplied =
      typeof context?.sourceIp === "string" ? context.sourceIp : "";
    const canonical = canonicalizeSourceIp(supplied);

    return canonical.length > 0 ? canonical : UNKNOWN_SOURCE_IP;
  }

  private auditLoginIdentifier(normalizedLogin: string): string {
    return normalizedLogin.length > 0
      ? normalizedLogin
      : UNKNOWN_LOGIN_IDENTIFIER;
  }

  private isRestrictedSession(
    input: PasswordChangeCommand,
    account: StaffAccount,
  ): boolean {
    if (input.sessionMode !== undefined) {
      return input.sessionMode === SessionMode.Restricted;
    }

    if (input.restricted !== undefined) {
      return input.restricted;
    }

    // A session created while must_change_password is set is restricted by
    // Requirement 6.5, so the account flag is a safe fallback.
    return account.mustChangePassword === true;
  }

  private async recordRateLimitAudit(
    normalizedLogin: string,
    sourceIp: string,
  ): Promise<void> {
    await this.audit.record({
      action: AuditAction.LoginRateLimited,
      outcome: AuditOutcome.Failure,
      sourceIp,
      actorLoginIdentifier: this.auditLoginIdentifier(normalizedLogin),
    });
  }
}