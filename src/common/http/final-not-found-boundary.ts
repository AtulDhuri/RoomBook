import { Injectable, OnModuleInit } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import type { NextFunction, Request, RequestHandler, Response } from "express";

import { buildErrorPageModel, prefersJson, safeErrorCopy } from "./safe-error";
import {
  renderSafeErrorPage,
  sendSafeErrorJson,
} from "./safe-error-renderer";

/**
 * Stable ordering marker for the terminal 404 boundary.
 *
 * The boundary is installed from an OnModuleInit hook, which Nest runs after
 * controller/route resolution and immediately before its own default
 * not-found and exception handlers. Adapter-level authorization middleware
 * (session resolution followed by AdminPathAuthorizationMiddleware) must be
 * registered with `app.use(...)` in `src/main.ts` before `app.init()` or
 * `app.listen()`. Those handlers then execute earlier in the Express stack
 * than this boundary and can protect Administrator_Paths before a 404.
 */
export const FINAL_NOT_FOUND_BOUNDARY =
  "room-booking-system/final-not-found-boundary";

export const FINAL_NOT_FOUND_BOUNDARY_ORDER = Object.freeze({
  after: "Nest route/controller resolution",
  before: "Nest default not-found and exception handlers",
  adminPathMiddleware: "app.use before app.init()",
} as const);

/**
 * Terminal, method-agnostic 404 handler. It deliberately does not inspect
 * sessions, cookies, roles, or Administrator_Paths: public non-Administrator
 * 404 pages require no authentication, and authorization for Administrator paths is
 * the responsibility of middleware that runs before this boundary.
 */
export function createFinalNotFoundHandler(): RequestHandler {
  return (request: Request, response: Response, next: NextFunction): void => {
    if (response.headersSent) {
      next();
      return;
    }

    const statusCode = 404;
    const copy = safeErrorCopy(statusCode);

    if (prefersJson(request)) {
      sendSafeErrorJson(response, statusCode, {
        statusCode,
        error: copy.title,
        message: copy.message,
      });
      return;
    }

    if (
      (request.method === "GET" || request.method === "HEAD") &&
      request.path !== "/"
    ) {
      response.redirect(302, "/");
      return;
    }

    renderSafeErrorPage(
      response,
      statusCode,
      copy.view,
      buildErrorPageModel(statusCode, undefined, request),
    );
  };
}

export function registerFinalNotFoundBoundary(adapter: {
  use: (...args: unknown[]) => unknown;
}): void {
  adapter.use(createFinalNotFoundHandler());
}

/**
 * Registers the terminal 404 handler at the stable ordering point described
 * by FINAL_NOT_FOUND_BOUNDARY_ORDER.
 */
@Injectable()
export class FinalNotFoundBoundary implements OnModuleInit {
  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  onModuleInit(): void {
    const adapter = this.httpAdapterHost.httpAdapter;

    if (adapter) {
      registerFinalNotFoundBoundary(adapter);
    }
  }
}