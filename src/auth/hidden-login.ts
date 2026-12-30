import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import {
  buildErrorPageModel,
  prefersJson,
  safeErrorCopy,
} from "../common/http/safe-error";
import { renderSafeErrorPage } from "../common/http/safe-error-renderer";

/*
 * Private sign-in addresses are rewritten internally. Their public canonical
 * paths never expose a login form, while unrelated requests continue to
 * normal route matching and the terminal landing-page redirect.
 */

export interface LoginPaths {
  readonly admin: string;
  readonly staff: string;
}

type Portal = keyof LoginPaths;

const PORTALS: readonly Portal[] = ["admin", "staff"];
const INTERNAL_PATHS: Record<Portal, string> = {
  admin: "/login/admin",
  staff: "/login/staff",
};
/** Long enough that the address cannot be found by trying words. */
const PRIVATE_PATH = /^\/[a-z0-9][a-z0-9-]{15,80}$/;
/** Remembers, for this browser only, which private page it already opened. */
const PORTAL_COOKIE = "rbs_portal";
const PORTAL_COOKIE_SECONDS = 30 * 24 * 60 * 60;

/**
 * Returns null when neither setting is present outside production, which
 * keeps the public sign-in pages. Error messages never include the values.
 */
export function readLoginPaths(
  env: NodeJS.ProcessEnv,
  production: boolean,
): LoginPaths | null {
  const admin = env.ADMIN_LOGIN_PATH?.trim() ?? "";
  const staff = env.STAFF_LOGIN_PATH?.trim() ?? "";
  if (admin === "" && staff === "" && !production) {
    return null;
  }
  if (!PRIVATE_PATH.test(admin) || !PRIVATE_PATH.test(staff) || admin === staff) {
    throw new Error(
      "ADMIN_LOGIN_PATH and STAFF_LOGIN_PATH must be two different paths, each '/' followed by 16 to 81 lowercase letters, digits, or hyphens.",
    );
  }
  return Object.freeze({ admin, staff });
}

function normalizePath(url: string): string {
  const path = url.split(/[?#]/, 1)[0].toLowerCase();
  return path.length > 1 ? path.replace(/\/+$/, "") || "/" : path;
}

export function createHiddenLoginMiddleware(
  paths: LoginPaths,
  key: Buffer,
  secureCookie: boolean,
): RequestHandler {
  const sign = (portal: Portal): string =>
    `${portal}.${createHmac("sha256", key).update(`portal:${portal}:${paths[portal]}`).digest("base64url")}`;

  // Signed, so a visitor cannot forge the cookie to learn an address.
  const rememberedPortal = (header: string | undefined): Portal | null => {
    for (const part of (header ?? "").split(";")) {
      const [name, value] = part.trim().split("=");
      if (name !== PORTAL_COOKIE || value === undefined) {
        continue;
      }
      const given = Buffer.from(value);
      const match = PORTALS.find((portal) => {
        const expected = Buffer.from(sign(portal));
        return (
          given.length === expected.length && timingSafeEqual(given, expected)
        );
      });
      if (match) {
        return match;
      }
    }
    return null;
  };

  const notFound = (request: Request, response: Response): void => {
    renderSafeErrorPage(
      response,
      404,
      safeErrorCopy(404).view,
      buildErrorPageModel(404, undefined, request),
    );
  };

  return (request: Request, response: Response, next: NextFunction): void => {
    response.setHeader("Cache-Control", "no-store");
    const path = normalizePath(request.url);

    const portal = PORTALS.find((name) => paths[name] === path);
    if (portal) {
      const attributes = `Path=/; HttpOnly; SameSite=Lax; Max-Age=${PORTAL_COOKIE_SECONDS}${secureCookie ? "; Secure" : ""}`;
      response.append(
        "Set-Cookie",
        `${PORTAL_COOKIE}=${sign(portal)}; ${attributes}`,
      );
      response.locals.loginAction = paths[portal];
      response.locals.hiddenLogin = true;
      request.url = INTERNAL_PATHS[portal] + request.url.slice(path.length);
      next();
      return;
    }

    const browserRead =
      (request.method === "GET" || request.method === "HEAD") &&
      !prefersJson(request);

    if (PORTALS.some((name) => INTERNAL_PATHS[name] === path)) {
      if (browserRead) response.redirect(302, "/");
      else notFound(request, response);
      return;
    }

    const remembered = rememberedPortal(request.headers.cookie);
    if (path === "/login" && remembered) {
      response.redirect(303, paths[remembered]);
      return;
    }

    if (path === "/login") {
      if (browserRead) response.redirect(302, "/");
      else notFound(request, response);
      return;
    }

    next();
  };
}
