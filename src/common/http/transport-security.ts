import type { NestExpressApplication } from "@nestjs/platform-express";
import type { NextFunction, Request, Response } from "express";

import type { AppConfig } from "../../config/app-config";
import { applySafeErrorHeaders } from "./safe-error-renderer";

/**
 * Trusted proxies and HTTPS enforcement. Register before every other handler.
 *
 * X-Forwarded-For and X-Forwarded-Proto are believed only when the request
 * comes from a listed proxy, so a client cannot choose its own rate-limit
 * address or claim that a plain connection is encrypted.
 */
export function configureTransportSecurity(
  app: NestExpressApplication,
  config: AppConfig,
): void {
  const trustProxy = config.http?.trustProxy ?? [];
  if (trustProxy.length > 0) {
    app.set("trust proxy", [...trustProxy]);
  }

  const origin = config.http?.publicOrigin;
  if (config.nodeEnv !== "production" || origin === undefined) {
    return;
  }

  app.use((request: Request, response: Response, next: NextFunction) => {
    if (request.secure) {
      next();
      return;
    }

    applySafeErrorHeaders(response);
    // The target host comes from configuration, never from the request.
    if (request.method === "GET" || request.method === "HEAD") {
      const path = request.originalUrl.startsWith("/") ? request.originalUrl : "/";
      response.redirect(308, origin + path);
      return;
    }
    // A form sent over plain HTTP has already exposed its contents.
    response.status(403).type("text").send("HTTPS is required.");
  });
}
