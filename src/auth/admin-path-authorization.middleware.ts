import {
  Injectable,
  NestMiddleware,
} from "@nestjs/common";
import type {
  NextFunction,
  Request,
  RequestHandler,
  Response,
} from "express";

import {
  buildErrorPageModel,
  prefersJson,
  safeErrorCopy,
} from "../common/http/safe-error";
import {
  renderSafeErrorPage,
  sendSafeErrorJson,
} from "../common/http/safe-error-renderer";
import { StaffRole } from "../staff/staff-account.entity";
import { getRequestSession } from "./session.middleware";
import { refuseSignedOut } from "./session-return";
import type { ResolvedSession } from "./session.service";

/**
 * Legacy Administrator prefix. Pages no longer live below it, but it stays
 * protected so old bookmarks are authorized before any redirect or 404.
 */
export const ADMINISTRATOR_PATH_PREFIX = "/admin";

/**
 * Path prefixes with method-agnostic Administrator protection. Route
 * metadata (@Roles(StaffRole.Admin)) remains the primary permission check;
 * this list is the adapter-level backstop that also covers unmatched methods
 * and paths.
 */
export const ADMINISTRATOR_PATH_PREFIXES: readonly string[] = Object.freeze([
  ADMINISTRATOR_PATH_PREFIX,
  "/staff",
  "/rooms",
  "/cancellation-policies",
  "/activity-log",
  "/reports/ca",
  "/settings",
]);

/** Old /admin pages and the paths that replaced them. */
export const LEGACY_ADMIN_REDIRECTS: readonly (readonly [string, string])[] =
  Object.freeze([
    ["/admin/staff", "/staff"],
    ["/admin/rooms", "/rooms"],
    ["/admin/cancellation-policies", "/cancellation-policies"],
    ["/admin/audit", "/activity-log"],
  ]);

/**
 * Stable adapter-level ordering contract.
 *
 * Session resolution is registered first and Administrator-path authorization
 * second with the underlying HTTP adapter. Both are registered before
 * app.init()/app.listen(), so they run before Nest route/controller
 * resolution and the terminal 404 boundary for every HTTP method.
 */
export const ADMIN_PATH_AUTHORIZATION_ORDER = Object.freeze({
  registration:
    "underlying HTTP adapter use before app.init()/app.listen()",
  after: "session resolution",
  before:
    "Nest route/controller resolution and FINAL_NOT_FOUND_BOUNDARY",
  matchAll: true,
} as const);

/**
 * Returns true when a raw or safely decoded pathname is an
 * Administrator_Path.
 *
 * Matching follows the router's case-insensitive, non-strict behavior at the
 * segment boundary of each prefix in ADMINISTRATOR_PATH_PREFIXES:
 * - `/staff`, `/staff/`, `/staff/new`, and case variants are protected.
 * - `/staffing` and other similarly prefixed paths are not protected.
 * - Percent-encoded separators are checked after one safe decode, so
 *   `/staff%2Fnew` cannot bypass protection.
 * - A decode failure fails closed as a protected path.
 *
 * The query string and fragment are not part of the pathname.
 */
export function isAdministratorPath(pathname: string): boolean {
  if (typeof pathname !== "string" || pathname.length === 0) {
    return false;
  }

  const rawPath = extractPathname(pathname);

  if (hasAdministratorBoundary(rawPath)) {
    return true;
  }

  try {
    return hasAdministratorBoundary(decodeURIComponent(rawPath));
  } catch {
    // Malformed percent-encoding cannot be proven non-Administrator.
    return true;
  }
}

/** Alias used by callers that shorten Administrator to admin. */
export const isAdminPath = isAdministratorPath;
export const isAdministratorRequestPath = isAdministratorPath;

/** Extracts a request pathname without its query string. */
export function requestPathname(request: Request): string {
  const original =
    typeof request.originalUrl === "string" &&
    request.originalUrl.length > 0
      ? request.originalUrl
      : undefined;
  const current =
    typeof request.url === "string" && request.url.length > 0
      ? request.url
      : undefined;

  return extractPathname(original ?? current ?? "");
}

/**
 * Method-agnostic Administrator_Path authorization.
 *
 * This handler performs no controller invocation, account lookup, staff
 * mutation, or audit write. It only reads the session state resolved by the
 * preceding session middleware. An authenticated Admin continues to normal
 * route processing or the generic 404 boundary.
 */
export function createAdminPathAuthorizationMiddleware(): RequestHandler {
  return (
    request: Request,
    response: Response,
    next: NextFunction,
  ): void => {
    if (!isAdministratorPath(requestPathname(request))) {
      next();
      return;
    }

    // Browser reads continue to Nest so registered routes use the global
    // guards and unmatched routes can reach the terminal redirect to `/`.
    if (
      (request.method === "GET" || request.method === "HEAD") &&
      !prefersJson(request)
    ) {
      next();
      return;
    }

    const session = getRequestSession(request);

    if (!isAuthenticatedSession(session)) {
      // The session middleware has already cleared an invalid cookie. The
      // redirect contains no protected content and applies to every method.
      refuseSignedOut(request, response);
      return;
    }

    if (
      session.mode === "restricted" ||
      session.account.role !== StaffRole.Admin
    ) {
      denyAdministratorPath(request, response);
      return;
    }

    next();
  };
}

/**
 * Maps a raw request URL below a legacy /admin prefix to its new location,
 * or returns null when the URL is not a known legacy page. Only the literal
 * path is matched (no decoding), and the result always starts with a new
 * fixed prefix, so it cannot point to another origin.
 */
export function legacyAdminRedirectTarget(rawUrl: string): string | null {
  const queryStart = rawUrl.search(/[?#]/);
  const path = queryStart === -1 ? rawUrl : rawUrl.slice(0, queryStart);
  const suffix = queryStart === -1 ? "" : rawUrl.slice(queryStart);
  const lowered = path.toLowerCase();

  for (const [legacyPrefix, newPrefix] of LEGACY_ADMIN_REDIRECTS) {
    if (lowered === legacyPrefix) {
      return `${newPrefix}${suffix}`;
    }

    if (lowered.startsWith(`${legacyPrefix}/`)) {
      return `${newPrefix}${path.slice(legacyPrefix.length)}${suffix}`;
    }
  }

  return null;
}

/**
 * GET-only permanent (308) redirects from the old /admin pages. It must be
 * registered after the Administrator-path authorization middleware, which has
 * already redirected anonymous requests to login and rejected Staff, so only
 * authenticated Administrators reach it. Other methods fall through to 404.
 */
export function createLegacyAdminRedirectMiddleware(): RequestHandler {
  return (
    request: Request,
    response: Response,
    next: NextFunction,
  ): void => {
    if (request.method !== "GET") {
      next();
      return;
    }

    const session = getRequestSession(request);
    const target = legacyAdminRedirectTarget(
      typeof request.originalUrl === "string"
        ? request.originalUrl
        : request.url,
    );

    if (
      target === null ||
      !isAuthenticatedSession(session) ||
      session.mode !== "authenticated" ||
      session.account.role !== StaffRole.Admin
    ) {
      next();
      return;
    }

    response.redirect(308, target);
  };
}

export function registerLegacyAdminRedirectMiddleware(
  app: AdminPathMiddlewareRegistry,
): RequestHandler {
  const middleware = createLegacyAdminRedirectMiddleware();

  app.use(middleware);

  return middleware;
}
/** Alias matching the design's middleware name. */
export const adminPathAuthorizationMiddleware =
  createAdminPathAuthorizationMiddleware();

export interface AdminPathMiddlewareRegistry {
  use: (handler: (...args: any[]) => unknown) => unknown;
}

/**
 * Registers the match-all middleware on the underlying HTTP adapter.
 *
 * Call after registerSessionMiddleware() and before app.init()/app.listen().
 */
export function registerAdminPathAuthorizationMiddleware(
  app: AdminPathMiddlewareRegistry,
): RequestHandler {
  const middleware = createAdminPathAuthorizationMiddleware();

  app.use(middleware);

  return middleware;
}

/**
 * Nest-compatible wrapper for callers that prefer a class middleware. The
 * application entrypoint uses the adapter-level registration above because
 * route-bound middleware does not observe method mismatches or unregistered
 * paths.
 */
@Injectable()
export class AdminPathAuthorizationMiddleware
  implements NestMiddleware
{
  private readonly handler = createAdminPathAuthorizationMiddleware();

  use(
    request: Request,
    response: Response,
    next: NextFunction,
  ): void {
    this.handler(request, response, next);
  }
}

function hasAdministratorBoundary(pathname: string): boolean {
  const normalized = pathname.toLowerCase();

  return ADMINISTRATOR_PATH_PREFIXES.some(
    (prefix) =>
      normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
}

function extractPathname(rawUrl: string): string {
  const withoutQuery = rawUrl.split(/[?#]/, 1)[0] ?? "";

  if (/^https?:\/\//i.test(withoutQuery)) {
    try {
      return new URL(withoutQuery).pathname;
    } catch {
      return withoutQuery;
    }
  }

  return withoutQuery;
}

function isAuthenticatedSession(
  session: ResolvedSession | null,
): session is ResolvedSession & {
  account: NonNullable<ResolvedSession["account"]>;
} {
  return (
    session !== null &&
    (session.mode === "authenticated" ||
      session.mode === "restricted") &&
    session.staffAccountId !== null &&
    session.account !== null
  );
}

function denyAdministratorPath(
  request: Request,
  response: Response,
): void {
  if (response.headersSent) {
    response.end();
    return;
  }

  const copy = safeErrorCopy(403);

  if (prefersJson(request)) {
    sendSafeErrorJson(response, 403, {
      statusCode: 403,
      error: copy.title,
      message: copy.message,
    });
    return;
  }

  renderSafeErrorPage(
    response,
    403,
    copy.view,
    buildErrorPageModel(403, undefined, request),
  );
}