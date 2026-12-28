import { createHmac, timingSafeEqual } from "node:crypto";

import { Injectable } from "@nestjs/common";

import type { ResolvedSession } from "./session.service";

/** Form field accepted by the CSRF guard. It is body-only. */
export const CSRF_TOKEN_FIELD_NAME = "_csrf";

/** Random per-session CSRF secret size. SessionService generates this value. */
export const CSRF_SECRET_BYTES = 32;

/** HMAC-SHA256 output size and its canonical base64url representation. */
export const CSRF_TOKEN_BYTES = 32;
export const CSRF_TOKEN_BASE64URL_LENGTH = 43;

/**
 * The server-side session material a CSRF token is bound to.
 *
 * `publicTokenId` is the random, non-secret identifier stored separately from
 * the cookie-token hash. `csrfSecret` is the independent random 32-byte
 * server-side secret. Neither the raw cookie token nor a value derived from it
 * is accepted here.
 */
export interface CsrfSessionBinding {
  readonly publicTokenId: string;
  readonly csrfSecret: Buffer | Uint8Array;
  readonly absoluteExpiresAt?: Date;
}

type ResolvedCsrfSessionBinding = Pick<
  ResolvedSession,
  "publicTokenId" | "csrfSecret"
> & {
  readonly absoluteExpiresAt?: Date;
};

const HTML_ATTRIBUTE_ESCAPES: Readonly<Record<string, string>> = Object.freeze({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#x27;",
  "`": "&#x60;",
  "=": "&#x3D;",
});

function escapeHtmlAttribute(value: string): string {
  return value.replace(/[&<>"'`=]/g, (character) => {
    return HTML_ATTRIBUTE_ESCAPES[character];
  });
}

function isCanonicalPublicTokenId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

function isCanonicalToken(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length !== CSRF_TOKEN_BASE64URL_LENGTH ||
    !/^[A-Za-z0-9_-]+$/.test(value)
  ) {
    return false;
  }

  const decoded = Buffer.from(value, "base64url");

  return (
    decoded.length === CSRF_TOKEN_BYTES &&
    decoded.toString("base64url") === value
  );
}

function isUsableAbsoluteExpiry(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

/**
 * Escapes a value for use in the hidden `_csrf` input's HTML attribute.
 *
 * Canonical tokens are base64url and need no escaping. The helper still
 * escapes every HTML-significant character so a caller can never turn the
 * value into markup, matching Handlebars' escaped `{{value}}` behavior.
 */
export function escapeCsrfToken(token: unknown): string {
  return typeof token === "string" ? escapeHtmlAttribute(token) : "";
}

/**
 * Renders the body-only CSRF field. The token never appears in a URL, cookie,
 * log message, or audit record; it is only placed in this escaped form value.
 */
export function renderCsrfHiddenInput(token: unknown): string {
  return `<input type="hidden" name="${CSRF_TOKEN_FIELD_NAME}" value="${escapeCsrfToken(token)}">`;
}

/**
 * Session-bound CSRF token generation and constant-time validation.
 *
 * The token is deterministic for a session's (csrfSecret, publicTokenId)
 * pair, so it can be recomputed without storing the raw token. Authentication
 * rotates the session and its CSRF secret, which rotates the token.
 */
@Injectable()
export class CsrfService {
  /**
   * Computes base64url(HMAC-SHA256(session.csrfSecret, session.publicTokenId)).
   */
  createToken(session: CsrfSessionBinding | ResolvedCsrfSessionBinding): string {
    const material = this.readSessionMaterial(session);

    if (material === null) {
      throw new TypeError("A valid session CSRF binding is required.");
    }

    return this.computeDigest(material.secret, material.publicTokenId).toString(
      "base64url",
    );
  }

  /** Alias for createToken, for call sites that describe token issuance. */
  generateToken(
    session: CsrfSessionBinding | ResolvedCsrfSessionBinding,
  ): string {
    return this.createToken(session);
  }

  /** Alias for createToken. */
  issueToken(session: CsrfSessionBinding | ResolvedCsrfSessionBinding): string {
    return this.createToken(session);
  }

  /**
   * Returns true only for a canonical token that matches the supplied
   * resolved session. A missing session, expired session, malformed token,
   * token issued to another session, or altered token all return false.
   *
   * The comparison of well-formed token bytes uses timingSafeEqual. The
   * optional `now` argument supports deterministic expiry checks.
   */
  validateToken(
    session: CsrfSessionBinding | ResolvedCsrfSessionBinding | null | undefined,
    candidate: unknown,
    now: Date = new Date(),
  ): boolean {
    const material = this.readSessionMaterial(session);

    if (material === null || !this.isSessionUnexpired(session, now)) {
      return false;
    }

    if (!isCanonicalToken(candidate)) {
      return false;
    }

    const expectedDigest = this.computeDigest(
      material.secret,
      material.publicTokenId,
    );
    const candidateDigest = Buffer.from(candidate, "base64url");

    return (
      candidateDigest.length === expectedDigest.length &&
      timingSafeEqual(candidateDigest, expectedDigest)
    );
  }

  /** Alias for validateToken. */
  isValidToken(
    session: CsrfSessionBinding | ResolvedCsrfSessionBinding | null | undefined,
    candidate: unknown,
    now: Date = new Date(),
  ): boolean {
    return this.validateToken(session, candidate, now);
  }

  /** Alias for validateToken. */
  verifyToken(
    session: CsrfSessionBinding | ResolvedCsrfSessionBinding | null | undefined,
    candidate: unknown,
    now: Date = new Date(),
  ): boolean {
    return this.validateToken(session, candidate, now);
  }

  /** Escaped hidden-input rendering, also exposed as a standalone helper. */
  renderHiddenInput(token: unknown): string {
    return renderCsrfHiddenInput(token);
  }

  private computeDigest(secret: Buffer, publicTokenId: string): Buffer {
    return createHmac("sha256", secret)
      .update(publicTokenId, "utf8")
      .digest();
  }

  private readSessionMaterial(
    session: CsrfSessionBinding | ResolvedCsrfSessionBinding | null | undefined,
  ): { secret: Buffer; publicTokenId: string } | null {
    if (typeof session !== "object" || session === null) {
      return null;
    }

    const { csrfSecret, publicTokenId } = session;

    if (
      !isCanonicalPublicTokenId(publicTokenId) ||
      !(
        Buffer.isBuffer(csrfSecret) || csrfSecret instanceof Uint8Array
      ) ||
      csrfSecret.length !== CSRF_SECRET_BYTES
    ) {
      return null;
    }

    return {
      // Copy key material so caller-side mutation cannot change validation
      // behavior partway through a request.
      secret: Buffer.from(csrfSecret),
      publicTokenId,
    };
  }

  private isSessionUnexpired(
    session: CsrfSessionBinding | ResolvedCsrfSessionBinding | null | undefined,
    now: Date,
  ): boolean {
    if (typeof session !== "object" || session === null) {
      return false;
    }

    // A resolved session always carries absoluteExpiresAt. Accepting an
    // omitted value keeps the service usable with the minimal binding shape
    // while still rejecting an explicitly expired resolved session.
    if (session.absoluteExpiresAt === undefined) {
      return true;
    }

    if (
      !isUsableAbsoluteExpiry(session.absoluteExpiresAt) ||
      !isUsableAbsoluteExpiry(now)
    ) {
      return false;
    }

    return now.getTime() < session.absoluteExpiresAt.getTime();
  }
}

/** Alias used by callers that name the helper after its form field. */
export const renderCsrfField = renderCsrfHiddenInput;