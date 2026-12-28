import { Logger } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";

import { getRequestId } from "./request-id";

const requestLogger = new Logger("HttpRequest");

const SAFE_HTTP_METHODS = new Set([
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
]);

/**
 * Logs only fixed operational fields. Request bodies, query strings, cookies,
 * authorization headers, user agents, and arbitrary error values are never
 * passed to the logger.
 */
export function logRedactedRequest(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  const startedAt = process.hrtime.bigint();

  response.on("finish", () => {
    const durationMs = Number((process.hrtime.bigint() - startedAt) / 1000000n);

    requestLogger.log(
      JSON.stringify({
        event: "request_completed",
        requestId: getRequestId(request) ?? "unavailable",
        method: SAFE_HTTP_METHODS.has(request.method)
          ? request.method
          : "OTHER",
        route: safeRoutePattern(request),
        statusCode: response.statusCode,
        durationMs,
      }),
    );
  });

  next();
}

function safeRoutePattern(request: Request): string {
  const routePath = (
    request as Request & { route?: { path?: unknown } }
  ).route?.path;

  if (typeof routePath !== "string") {
    return "unmatched";
  }

  // Express route patterns are application-authored. Reject unexpected or
  // control-character-bearing values instead of copying them into logs.
  return /^\/[A-Za-z0-9/_:.?*-]*$/.test(routePath) ? routePath : "route";
}