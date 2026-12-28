import type { NextFunction, Request, Response } from "express";

/**
 * Browser security controls required on HTML responses.
 *
 * Applying them to every response also covers error pages rendered before a
 * content type has been selected and keeps the policy identical for pages
 * reached through redirects.
 */
export const BROWSER_SECURITY_HEADERS = Object.freeze({
  "Content-Security-Policy":
    "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "X-Robots-Tag": "noindex, nofollow",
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

  // Browsers ignore this over plain HTTP, so it is sent only in production.
  if (process.env.NODE_ENV === "production") {
    response.setHeader("Strict-Transport-Security", "max-age=31536000");
  }
  next();
}