import type { Response } from "express";

import type { AppConfig } from "../config/app-config";
import { isCanonicalSessionToken } from "./session.service";

/** The only cookie the session boundary reads or writes. */
export const SESSION_COOKIE_NAME = "rbs_session";

/** The session cookie is host-only and available to every application path. */
export const SESSION_COOKIE_PATH = "/";

/** SameSite is a second layer; CSRF validation remains independently required. */
export const SESSION_COOKIE_SAME_SITE = "Lax";

/** Clearing uses a fixed past expiry and never a Domain attribute. */
export const SESSION_COOKIE_CLEARED_EXPIRES =
  "Thu, 01 Jan 1970 00:00:00 GMT";

/**
 * Cookie values are always HttpOnly. `Secure` is mandatory in production and
 * may additionally be enabled in other environments through COOKIE_SECURE.
 *
 * The Domain attribute is deliberately absent: the cookie is host-only.
 * Expiry is also deliberately absent for live sessions: the browser treats
 * the cookie as a session cookie while server-side idle and absolute limits
 * remain authoritative.
 */
export interface SessionCookiePolicy {
  readonly name: typeof SESSION_COOKIE_NAME;
  readonly path: typeof SESSION_COOKIE_PATH;
  readonly sameSite: typeof SESSION_COOKIE_SAME_SITE;
  readonly httpOnly: true;
  readonly secure: boolean;
}

export type SessionCookieConfig = {
  readonly nodeEnv: AppConfig["nodeEnv"];
  readonly session: Pick<AppConfig["session"], "cookieSecure">;
};

/**
 * Result of reading the Cookie header.
 *
 * `malformed` means a session cookie was presented but is not a single
 * canonical opaque token. `missing` means no session cookie was presented.
 * Both outcomes leave the request without a resolved session, but only a
 * presented malformed value causes the browser cookie to be cleared.
 */
export type SessionCookieRead =
  | { readonly status: "missing" }
  | { readonly status: "malformed" }
  | { readonly status: "present"; readonly token: string };

/**
 * RFC 6265 cookie-octet allowlist. It excludes whitespace, control characters,
 * quotes, comma, semicolon, and backslash so a serialized value cannot alter
 * the Set-Cookie header structure.
 */
const SAFE_COOKIE_VALUE = /^[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]+$/;

/**
 * Secure is derived from validated configuration, with production treated as
 * unconditionally secure even if a caller supplies an inconsistent object.
 */
export function shouldUseSecureSessionCookie(
  config: SessionCookieConfig,
): boolean {
  return config.nodeEnv === "production" || config.session.cookieSecure === true;
}

export function sessionCookiePolicy(
  config: SessionCookieConfig,
): SessionCookiePolicy {
  return Object.freeze({
    name: SESSION_COOKIE_NAME,
    path: SESSION_COOKIE_PATH,
    sameSite: SESSION_COOKIE_SAME_SITE,
    httpOnly: true,
    secure: shouldUseSecureSessionCookie(config),
  });
}

/**
 * Reads only the rbs_session member of a Cookie header.
 *
 * Other cookies are ignored. Duplicate session cookies, an empty value, or a
 * non-canonical value are treated as malformed so an attacker cannot choose
 * between multiple interpretations of the session cookie.
 */
export function parseSessionCookie(
  cookieHeader: string | null | undefined,
): SessionCookieRead {
  if (typeof cookieHeader !== "string" || cookieHeader.length === 0) {
    return { status: "missing" };
  }

  const values: string[] = [];
  let malformed = false;

  for (const segment of cookieHeader.split(";")) {
    const trimmed = segment.trim();

    if (trimmed.length === 0) {
      continue;
    }

    const separator = trimmed.indexOf("=");
    const name =
      separator === -1 ? trimmed : trimmed.slice(0, separator).trim();

    if (name !== SESSION_COOKIE_NAME) {
      continue;
    }

    if (separator === -1) {
      malformed = true;
      continue;
    }

    const value = trimmed.slice(separator + 1).trim();

    if (value.length === 0) {
      malformed = true;
      continue;
    }

    values.push(value);
  }

  if (values.length === 0) {
    return malformed ? { status: "malformed" } : { status: "missing" };
  }

  if (malformed || values.length !== 1) {
    return { status: "malformed" };
  }

  return isCanonicalSessionToken(values[0])
    ? { status: "present", token: values[0] }
    : { status: "malformed" };
}

/**
 * Serializes a live session cookie with exactly the Phase 1 attributes:
 * HttpOnly, Path=/, SameSite=Lax, no Domain, and production Secure.
 *
 * The caller must pass only the opaque session token. Account attributes,
 * roles, CSRF secrets, and session identifiers are never part of this value.
 */
export function serializeSessionCookie(
  rawToken: string,
  config: SessionCookieConfig,
): string {
  if (!isSafeCookieValue(rawToken)) {
    throw new TypeError("The session cookie value must be a safe opaque token.");
  }

  return serializeCookie(rawToken, config, false);
}

/**
 * Serializes the clearing cookie used for malformed, unknown, expired, and
 * revoked sessions. It keeps the same name, path, and security attributes as
 * the live cookie and adds only a past expiry.
 */
export function serializeExpiredSessionCookie(
  config: SessionCookieConfig,
): string {
  return serializeCookie("", config, true);
}

/**
 * Appends a Set-Cookie value without discarding cookies already prepared by
 * another boundary. Returns false when headers are already committed.
 */
export function appendSetCookie(response: Response, value: string): boolean {
  if (response.headersSent) {
    return false;
  }

  const current =
    typeof response.getHeader === "function"
      ? response.getHeader("Set-Cookie")
      : undefined;

  if (current === undefined) {
    response.setHeader("Set-Cookie", value);
  } else {
    const existing = Array.isArray(current)
      ? current.map((entry) => String(entry))
      : [String(current)];

    response.setHeader("Set-Cookie", [...existing, value]);
  }

  return true;
}

/** Sets a live session cookie on the response. */
export function setSessionCookie(
  response: Response,
  rawToken: string,
  config: SessionCookieConfig,
): boolean {
  return appendSetCookie(response, serializeSessionCookie(rawToken, config));
}

/**
 * Expires an invalid session cookie. The value is empty, the expiry is in the
 * past, and no Domain attribute is ever emitted.
 */
export function clearSessionCookie(
  response: Response,
  config: SessionCookieConfig,
): boolean {
  return appendSetCookie(
    response,
    serializeExpiredSessionCookie(config),
  );
}

function isSafeCookieValue(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    SAFE_COOKIE_VALUE.test(value)
  );
}

function serializeCookie(
  value: string,
  config: SessionCookieConfig,
  expired: boolean,
): string {
  const policy = sessionCookiePolicy(config);
  const parts = [
    `${policy.name}=${value}`,
    "HttpOnly",
    `Path=${policy.path}`,
    `SameSite=${policy.sameSite}`,
  ];

  if (policy.secure) {
    parts.push("Secure");
  }

  if (expired) {
    parts.push(`Expires=${SESSION_COOKIE_CLEARED_EXPIRES}`);
  }

  return parts.join("; ");
}