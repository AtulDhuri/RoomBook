import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
} from "@nestjs/common";
import type { NextFunction, Request, RequestHandler, Response } from "express";

import { clearSessionCookie } from "../auth/session-cookie";
import { getRequestSessionState } from "../auth/session.middleware";
import type { AppConfig } from "../config/app-config";
import { APP_CONFIG } from "../config/config.tokens";
import { prefersJson } from "../common/http/safe-error";
import {
  renderSafeErrorPage,
  sendSafeErrorJson,
} from "../common/http/safe-error-renderer";
import { DEFAULT_PRODUCT_NAME } from "../common/views/handlebars-view";

export const TRIAL_EXPIRED_CODE = "TRIAL_EXPIRED";
export const TRIAL_EXPIRED_MESSAGE =
  "The trial period has ended. Contact your service provider to renew access.";

function expiryDisplay(expiresAtMs: number): string {
  const value = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(expiresAtMs));
  return `${value} IST`;
}

/** Returns true when the matched route may continue. */
function enforceTrialAccess(
  request: Request,
  response: Response,
  config: AppConfig,
  requestTime: number,
): boolean {
  const trial = config.trial;
  if (trial === undefined) {
    return true;
  }

  if (requestTime < trial.expiresAtMs) {
    if (requestTime >= trial.warningStartsAtMs) {
      const daysRemaining = Math.max(
        1,
        Math.ceil((trial.expiresAtMs - requestTime) / 86_400_000),
      );
      response.locals.trialWarning = Object.freeze({
        text: `Trial access ends on ${expiryDisplay(trial.expiresAtMs)}. ${daysRemaining} ${daysRemaining === 1 ? "day" : "days"} remaining. Contact your service provider to renew access.`,
      });
    }
    return true;
  }

  const sessionState = getRequestSessionState(request);
  if (sessionState?.cookiePresented) {
    clearSessionCookie(response, config);
  }
  response.setHeader("Cache-Control", "no-store");

  if (prefersJson(request)) {
    sendSafeErrorJson(response, 403, {
      statusCode: 403,
      error: "Trial expired",
      code: TRIAL_EXPIRED_CODE,
      message: TRIAL_EXPIRED_MESSAGE,
    });
  } else {
    renderSafeErrorPage(response, 403, "errors/trial-expired", {
      pageTitle: "Renew access",
      productName: DEFAULT_PRODUCT_NAME,
      errorMessage: TRIAL_EXPIRED_MESSAGE,
    });
  }
  return false;
}

/**
 * Route-aware trial guard. Nest invokes it only after a route matches, so an
 * unmatched browser URL can still reach the terminal redirect to `/`.
 */
@Injectable()
export class TrialAccessGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    return enforceTrialAccess(
      http.getRequest<Request>(),
      http.getResponse<Response>(),
      this.config,
      Date.now(),
    );
  }
}

/** Factory retained for focused boundary checks outside a Nest application. */
export function createTrialAccessMiddleware(
  config: AppConfig,
  now: () => number = Date.now,
): RequestHandler {
  return (request: Request, response: Response, next: NextFunction): void => {
    if (enforceTrialAccess(request, response, config, now())) {
      next();
    }
  };
}
