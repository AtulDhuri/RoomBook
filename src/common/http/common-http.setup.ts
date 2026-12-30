import type { NestExpressApplication } from "@nestjs/platform-express";

import { assignRequestId } from "./request-id";
import { logRedactedRequest } from "./request-logger";
import { applyBrowserSecurityHeaders } from "./security-headers";
import { registerLocalStaticAssets } from "./static-assets";

export const URL_ENCODED_BODY_LIMIT = "16kb";

/**
 * Registers the common HTTP controls in pipeline order before Nest route
 * initialization. Session, authorization, CSRF, and exception handling are
 * registered by their own tasks.
 */
export function configureCommonHttp(app: NestExpressApplication): void {
  app.disable("x-powered-by");
  app.useBodyParser("urlencoded", {
    extended: false,
    limit: URL_ENCODED_BODY_LIMIT,
  });

  app.use(assignRequestId);
  app.use(applyBrowserSecurityHeaders);
  app.use(logRedactedRequest);

  registerLocalStaticAssets(app);
}
