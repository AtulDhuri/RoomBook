/**
 * The product is offered for desktop and laptop computers only. Unless
 * MOBILE_ACCESS_ENABLED=true, a mobile phone receives a short static notice in
 * place of every page. Tablets are treated as before.
 *
 * This is a product decision, not a security or licensing control: the check
 * relies on what the browser says about itself. All mobile styles, templates
 * and scripts remain in the application for when the flag is turned on.
 */
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { NextFunction, Request, Response } from "express";
import type { IncomingHttpHeaders } from "node:http";

import type { AppConfig } from "../../config/app-config";

const TABLET = /iPad|Tablet/i;
const PHONE = /iPhone|iPod|Windows Phone|Android.+Mobile|Mobile.+Firefox|BlackBerry|BB10|Opera Mini/i;

/**
 * Decided from the user agent alone. The Sec-CH-UA-Mobile hint is not used, so
 * that it can never restrict a tablet.
 */
export function isMobilePhone(headers: IncomingHttpHeaders): boolean {
  const agent = String(headers["user-agent"] ?? "");
  return !TABLET.test(agent) && PHONE.test(agent);
}

/** Holds no application data. Styles come from the local stylesheet. */
export const DESKTOP_REQUIRED_PAGE = `<!doctype html>
<html lang="en-IN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Desktop Version Required</title>
  <link rel="stylesheet" href="/assets/css/app.css">
</head>
<body>
  <div class="app is-public">
    <div class="app-main">
      <main class="main-content">
        <section class="error-page" aria-labelledby="desktop-required-title">
          <h1 id="desktop-required-title">Desktop Version Required</h1>
          <p>This application is not available on mobile phones.</p>
          <p>Please use a desktop, laptop, or large-screen tablet to continue.</p>
        </section>
      </main>
    </div>
  </div>
</body>
</html>
`;

/**
 * Register after the static assets and before sessions and routes, so that a
 * phone creates no session and reaches no handler.
 */
export function configureDesktopOnly(app: NestExpressApplication, config: AppConfig): void {
  if (config.http?.mobileAccessEnabled === true) {
    return;
  }
  app.use((request: Request, response: Response, next: NextFunction) => {
    if (!isMobilePhone(request.headers)) {
      next();
      return;
    }
    const read = request.method === "GET" || request.method === "HEAD";
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Vary", "User-Agent");
    response
      .status(read ? 200 : 403)
      .type("html")
      .send(DESKTOP_REQUIRED_PAGE);
  });
}
