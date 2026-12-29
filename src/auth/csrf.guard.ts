import {
  applyDecorators,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Optional,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";

import {
  CSRF_SECRET_BYTES,
  CSRF_TOKEN_FIELD_NAME,
  CsrfService,
  CsrfSessionBinding,
} from "./csrf.service";
import type { ResolvedSession } from "./session.service";

/** HTTP methods that do not change state and therefore need no CSRF token. */
export const CSRF_SAFE_METHODS = Object.freeze([
  "GET",
  "HEAD",
  "OPTIONS",
] as const);

/** HTTP methods that must carry a body-only CSRF token on registered routes. */
export const CSRF_UNSAFE_METHODS = Object.freeze([
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
] as const);

/**
 * Canonical request property for the resolved session.
 *
 * Session middleware runs before this guard and attaches the already-resolved
 * session to `request.session`. The alternate property names below are
 * accepted so the guard remains compatible with request-local session
 * conventions without ever re-reading the cookie or performing session
 * lookup itself.
 */
export const CSRF_SESSION_REQUEST_KEY = "session";

export const CSRF_SESSION_REQUEST_KEYS = Object.freeze([
  CSRF_SESSION_REQUEST_KEY,
  "rbsSession",
  "resolvedSession",
  "authSession",
] as const);

export const CSRF_REJECTION_MESSAGE =
  "The request could not be validated. Return to the form and try again.";

/** Fixed HTTP 403 response. The submitted token is never included. */
export class CsrfRejectedException extends ForbiddenException {
  constructor() {
    super({
      statusCode: 403,
      error: "Forbidden",
      message: CSRF_REJECTION_MESSAGE,
      // Lets the browser refresh an out-of-date page by itself.
      code: "PAGE_EXPIRED",
    });
    this.name = "CsrfRejectedException";
  }
}

export interface CsrfRequest extends Request {
  rbsSession?: ResolvedSession | CsrfSessionBinding | null;
  resolvedSession?: ResolvedSession | CsrfSessionBinding | null;
  authSession?: ResolvedSession | CsrfSessionBinding | null;
  // `session` is declared by the session middleware's Express augmentation
  // and is intentionally inherited here without redeclaration.
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCsrfSessionBinding(value: unknown): value is CsrfSessionBinding {
  if (!isRecord(value)) {
    return false;
  }

  const secret = value.csrfSecret;

  return (
    typeof value.publicTokenId === "string" &&
    value.publicTokenId.length > 0 &&
    (Buffer.isBuffer(secret) || secret instanceof Uint8Array) &&
    secret.length === CSRF_SECRET_BYTES
  );
}

/**
 * Reads the already-resolved session attached by earlier session middleware.
 * The guard never reads the Session_Cookie or performs a database lookup.
 */
export function readCsrfSession(request: unknown): CsrfSessionBinding | null {
  if (!isRecord(request)) {
    return null;
  }

  for (const key of CSRF_SESSION_REQUEST_KEYS) {
    const candidate = request[key];

    if (isCsrfSessionBinding(candidate)) {
      return candidate;
    }
  }

  return null;
}

/**
 * Extracts `_csrf` exclusively from the URL-encoded request body.
 *
 * Query parameters, route parameters, headers, cookies, and inherited object
 * properties are never consulted. Duplicate fields (arrays), nested values,
 * and non-string values are malformed and return null.
 */
export function extractCsrfTokenFromBody(body: unknown): string | null {
  if (!isRecord(body)) {
    return null;
  }

  if (!Object.prototype.hasOwnProperty.call(body, CSRF_TOKEN_FIELD_NAME)) {
    return null;
  }

  try {
    const candidate = body[CSRF_TOKEN_FIELD_NAME];
    return typeof candidate === "string" ? candidate : null;
  } catch {
    return null;
  }
}

/**
 * Route-specific CSRF protection for registered state-changing handlers.
 *
 * This guard is intentionally not a global guard and has no `APP_GUARD`
 * registration. Bind it with `@UseGuards(CsrfGuard)` or `@CsrfProtected()` on
 * each registered POST/PUT/PATCH/DELETE handler only. Unmatched method/path
 * combinations therefore continue to normal 404 handling for an
 * authenticated Admin.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  private readonly csrfService: CsrfService;

  constructor(@Optional() csrfService?: CsrfService) {
    // CsrfService is stateless, so the guard remains safe to instantiate
    // directly when a module has no provider registration.
    this.csrfService = csrfService ?? new CsrfService();
  }

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const request = http.getRequest<CsrfRequest | undefined>();
    const method =
      typeof request?.method === "string"
        ? request.method.toUpperCase()
        : "";

    // CSRF is required for state-changing methods. Safe methods remain
    // usable when a route decorator is reused for a read-only handler.
    if ((CSRF_SAFE_METHODS as readonly string[]).includes(method)) {
      return true;
    }

    const session = this.resolveSession(http, request);
    const token = extractCsrfTokenFromBody(request?.body);

    if (
      session === null ||
      token === null ||
      !this.csrfService.validateToken(session, token)
    ) {
      throw new CsrfRejectedException();
    }

    return true;
  }

  private resolveSession(
    http: ReturnType<ExecutionContext["switchToHttp"]>,
    request: CsrfRequest | undefined,
  ): CsrfSessionBinding | null {
    const fromRequest = readCsrfSession(request);

    if (fromRequest !== null) {
      return fromRequest;
    }

    // Some middleware attaches request-local state to response locals for
    // rendering. Accept that equivalent resolved session without reading any
    // cookie or raw token. Minimal test hosts may not expose a response.
    if (typeof http.getResponse !== "function") {
      return null;
    }

    const response = http.getResponse<
      { locals?: Record<string, unknown> } | undefined
    >();

    return readCsrfSession(response?.locals);
  }
}

/**
 * Convenience binding for a single registered route handler.
 *
 * It deliberately uses route-level `@UseGuards` metadata only; it must never
 * be wired through `APP_GUARD`, global middleware, or a controller-wide
 * decorator on routes that include unmatched method/path combinations.
 */
export function CsrfProtected(): MethodDecorator & ClassDecorator {
  return applyDecorators(UseGuards(CsrfGuard));
}

/** Alias for CsrfProtected. */
export const RequireCsrf = CsrfProtected;