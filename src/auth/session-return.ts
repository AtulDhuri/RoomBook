/**
 * What happens to a request that needs a signed-in session and has none.
 *
 * A short-lived cookie remembers the page that was asked for, and whether a
 * session expired, so that sign-in can say so and return there. The value is
 * client-controlled, so it is validated every time it is read, and it grants
 * nothing: the destination is authorized again like any other request.
 */
import type { Request, Response } from "express";

import { prefersJson } from "../common/http/safe-error";
import { sendSafeErrorJson } from "../common/http/safe-error-renderer";
import { appendSetCookie } from "./session-cookie";
import { getRequestSessionState, redirectToLogin } from "./session.middleware";

export const RETURN_COOKIE_NAME = "rbs_return";
export const SESSION_EXPIRED_CODE = "SESSION_EXPIRED";
export const SESSION_EXPIRED_MESSAGE = "Your session has expired. Please sign in again.";

const RETURN_COOKIE_SECONDS = 15 * 60;
const MAX_PATH_LENGTH = 512;
const SAFE_CHARACTERS = /^\/[A-Za-z0-9\-._~/?=&%+,]*$/;
/** Pages that sign-in may return to. JSON and sign-in routes are not listed. */
const RETURN_PAGES = new RegExp(
  String.raw`^\/(?:$|\?)|^\/(?:bookings|guests|payments|staff|rooms|cancellation-policies|` +
    String.raw`activity-log|settings|account\/password)(?:$|[/?])`,
);

export interface ReturnState {
  readonly expired: boolean;
  readonly path: string | null;
}

export function isSafeReturnPath(path: unknown): path is string {
  return (
    typeof path === "string" &&
    path.length <= MAX_PATH_LENGTH &&
    SAFE_CHARACTERS.test(path) &&
    !path.startsWith("//") &&
    !path.includes("..") &&
    !/%(2e|2f|5c)/i.test(path) &&
    !path.startsWith("/bookings/rooms") &&
    RETURN_PAGES.test(path)
  );
}

export function readReturnState(request: Request): ReturnState {
  const header = request?.headers?.cookie;
  const match =
    typeof header === "string"
      ? new RegExp(`(?:^|;)\\s*${RETURN_COOKIE_NAME}=([01])\\.([A-Za-z0-9_-]*)`).exec(header)
      : null;
  if (match === null) {
    return { expired: false, path: null };
  }
  const path = Buffer.from(match[2], "base64url").toString("utf8");
  return { expired: match[1] === "1", path: isSafeReturnPath(path) ? path : null };
}

function writeCookie(request: Request, response: Response, value: string, maxAge: number): void {
  const secure = request.secure === true || process.env.NODE_ENV === "production";
  appendSetCookie(
    response,
    `${RETURN_COOKIE_NAME}=${value}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`,
  );
}

export function clearReturnState(request: Request, response: Response): void {
  writeCookie(request, response, "", 0);
}

/**
 * Refuses an unauthenticated request. A script request gets a 401 that says
 * the session expired; a page request is redirected to sign-in as before.
 */
export function refuseSignedOut(request: Request, response: Response): void {
  if (response.headersSent) {
    return;
  }
  const headers = request.headers ?? {};
  const script = prefersJson({ headers } as Request);
  const method = String(request.method ?? "").toUpperCase();

  if (script || method === "GET" || method === "HEAD") {
    const previous = readReturnState(request);
    const expired = script || previous.expired || getRequestSessionState(request)?.status === "invalid";
    const asked = request.originalUrl;
    const path = !script && isSafeReturnPath(asked) ? asked : previous.path;

    if (expired || path !== null) {
      const encoded = Buffer.from(path ?? "", "utf8").toString("base64url");
      writeCookie(request, response, `${expired ? 1 : 0}.${encoded}`, RETURN_COOKIE_SECONDS);
    }
  }

  if (script) {
    sendSafeErrorJson(response, 401, {
      statusCode: 401,
      code: SESSION_EXPIRED_CODE,
      message: SESSION_EXPIRED_MESSAGE,
    });
    return;
  }
  redirectToLogin(response);
}
