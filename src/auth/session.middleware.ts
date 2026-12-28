import type {
  NextFunction,
  Request,
  RequestHandler,
  Response,
} from "express";

import {
  clearSessionCookie,
  parseSessionCookie,
  SessionCookieConfig,
} from "./session-cookie";
import type { ResolvedSession, SessionService } from "./session.service";

/** Fixed browser destination for protected requests without a usable session. */
export const LOGIN_REDIRECT_PATH = "/login";

/**
 * Stable adapter-level ordering point for session resolution.
 *
 * Session resolution must be registered with app.use() after the common HTTP
 * controls and before administrator-path authorization, CSRF, authentication
 * guards, Nest route/controller resolution, and the terminal 404 boundary.
 * Registering it before app.init()/app.listen() keeps that ordering true for
 * every HTTP method, including requests that later become public 404 pages.
 */
export const SESSION_MIDDLEWARE_ORDER = Object.freeze({
  after: "configureCommonHttp(app)",
  before:
    "AdminPathAuthorizationMiddleware, CSRF, authentication guards, Nest route/controller resolution, and FINAL_NOT_FOUND_BOUNDARY",
  registration: "app.use before app.init()/app.listen()",
} as const);

/** The session service surface used by the middleware. */
export type SessionResolver = Pick<SessionService, "resolve">;

export type SessionResolutionStatus = "missing" | "invalid" | "resolved";

/**
 * Request-local session state. It is never serialized into a cookie, HTML, or
 * a URL. The raw token is deliberately absent.
 */
export interface RequestSessionState {
  readonly status: SessionResolutionStatus;
  readonly session: ResolvedSession | null;
  readonly cookiePresented: boolean;
  readonly cookieCleared: boolean;
}

/** Request shape after session resolution has run. */
export type SessionRequest = Request & {
  session: ResolvedSession | null;
  sessionState: RequestSessionState;
};

declare global {
  namespace Express {
    interface Request {
      /** Resolved server-side session, or null for missing/invalid cookies. */
      session?: ResolvedSession | null;
      /** Resolution outcome used by later authorization boundaries. */
      sessionState?: RequestSessionState;
    }
  }
}

/**
 * Resolves the rbs_session cookie on every request.
 *
 * Behavior:
 * - Missing cookie: continue anonymously with no session and no Set-Cookie.
 * - Malformed cookie: clear it and continue without a session.
 * - Unknown, expired, or revoked session: clear the cookie and continue
 *   without a session.
 * - Valid session: attach the server-side ResolvedSession and continue.
 *
 * The middleware never redirects by itself. Public pages and public 404
 * responses therefore remain reachable. A later route-protection boundary
 * uses getRequestSession()/denyProtectedRequest() only for protected routes.
 * Unexpected lookup failures go to the normal safe error boundary.
 */
export function createSessionMiddleware(
  sessionService: SessionResolver,
  config: SessionCookieConfig,
): RequestHandler {
  return (
    request: Request,
    response: Response,
    next: NextFunction,
  ): void => {
    const cookie = parseSessionCookie(readCookieHeader(request));

    if (cookie.status === "missing") {
      attachSessionState(request, {
        status: "missing",
        session: null,
        cookiePresented: false,
        cookieCleared: false,
      });
      next();
      return;
    }

    if (cookie.status === "malformed") {
      const cookieCleared = clearSessionCookie(response, config);

      attachSessionState(request, {
        status: "invalid",
        session: null,
        cookiePresented: true,
        cookieCleared,
      });
      next();
      return;
    }

    let resolution: ReturnType<SessionResolver["resolve"]>;

    try {
      resolution = sessionService.resolve(cookie.token, new Date());
    } catch (error) {
      next(error);
      return;
    }

    resolution.then(
      (session) => {
        if (session === null) {
          const cookieCleared = clearSessionCookie(response, config);

          attachSessionState(request, {
            status: "invalid",
            session: null,
            cookiePresented: true,
            cookieCleared,
          });
        } else {
          attachSessionState(request, {
            status: "resolved",
            session,
            cookiePresented: true,
            cookieCleared: false,
          });
        }

        next();
      },
      (error: unknown) => next(error),
    );
  };
}

/**
 * Adapter-level registration helper. Call this before app.init()/app.listen()
 * and before the terminal 404 boundary is installed. The handler runs as a
 * match-all `use` middleware, so it also observes method mismatches and
 * unregistered paths.
 */
export interface SessionMiddlewareRegistry {
  use: (handler: (...args: any[]) => unknown) => unknown;
}

export function registerSessionMiddleware(
  app: SessionMiddlewareRegistry,
  sessionService: SessionResolver,
  config: SessionCookieConfig,
): RequestHandler {
  const middleware = createSessionMiddleware(sessionService, config);

  app.use(middleware);

  return middleware;
}

/** Returns the resolved session, or null when the request has none. */
export function getRequestSession(
  request: Request,
): ResolvedSession | null {
  return (request as Partial<SessionRequest>).session ?? null;
}

/** Returns the full resolution outcome, including invalid-cookie state. */
export function getRequestSessionState(
  request: Request,
): RequestSessionState | undefined {
  return (request as Partial<SessionRequest>).sessionState;
}

/**
 * Redirects a protected request to login without rendering protected content.
 *
 * This is intentionally separate from session resolution: public routes and
 * public 404 pages never call it. Later authentication/authorization
 * boundaries call it only after deciding that the requested route requires
 * protection.
 */
export function redirectToLogin(response: Response): void {
  if (response.headersSent) {
    return;
  }

  response.statusCode = 302;
  response.setHeader("Location", LOGIN_REDIRECT_PATH);
  response.end();
}

/**
 * Denies a protected request: expires a presented invalid cookie if the
 * session layer has not already done so, then redirects to login.
 */
export function denyProtectedRequest(
  request: Request,
  response: Response,
  config: SessionCookieConfig,
): void {
  const state = getRequestSessionState(request);

  if (state?.status === "invalid" && !state.cookieCleared) {
    clearSessionCookie(response, config);
  }

  redirectToLogin(response);
}

function readCookieHeader(request: Request): string | undefined {
  const headers = request.headers as
    | Record<string, unknown>
    | undefined;
  const header = headers?.cookie;

  if (typeof header === "string") {
    return header;
  }

  if (Array.isArray(header)) {
    return header.map((value) => String(value)).join("; ");
  }

  return undefined;
}

function attachSessionState(
  request: Request,
  state: RequestSessionState,
): void {
  const sessionRequest = request as SessionRequest;

  sessionRequest.session = state.session;
  sessionRequest.sessionState = state;
}

export {
  SESSION_COOKIE_CLEARED_EXPIRES,
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_PATH,
  SESSION_COOKIE_SAME_SITE,
  clearSessionCookie,
  parseSessionCookie,
  serializeExpiredSessionCookie,
  serializeSessionCookie,
  sessionCookiePolicy,
  setSessionCookie,
  shouldUseSecureSessionCookie,
} from "./session-cookie";

export type {
  SessionCookieConfig,
  SessionCookiePolicy,
  SessionCookieRead,
} from "./session-cookie";