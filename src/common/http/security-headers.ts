import type { NextFunction, Request, Response } from "express";

/**
 * Browser security controls required on HTML responses.
 *
 * Applying them to every response also covers error pages rendered before a
 * content type has been selected and keeps the policy identical for pages
 * reached through redirects.
 */
export const BROWSER_SECURITY_HEADERS = Object.freeze({
  "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
});

export function applyBrowserSecurityHeaders(
  _request: Request,
  response: Response,
  next: NextFunction,
): void {
  for (const [name, value] of Object.entries(BROWSER_SECURITY_HEADERS)) {
    response.setHeader(name, value);
  }

  next();
}