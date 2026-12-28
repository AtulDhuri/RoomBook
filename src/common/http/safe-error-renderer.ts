import type { Response } from "express";

import type { ErrorPageViewModel } from "../views/view-models";
import { BROWSER_SECURITY_HEADERS } from "./security-headers";
import { safeErrorCopy } from "./safe-error";

/**
 * Applies the same browser headers as the normal middleware chain. Error
 * responses can be produced before that chain (for example body-parser
 * failures), so the headers are repeated here rather than assumed.
 */
export function applySafeErrorHeaders(response: Response): void {
  if (response.headersSent) {
    return;
  }

  for (const [name, value] of Object.entries(BROWSER_SECURITY_HEADERS)) {
    response.setHeader(name, value);
  }
}

/**
 * Renders an error view through the configured Handlebars engine. The
 * callback is always supplied so a rendering failure cannot fall back into
 * Nest's error pipeline and risk an exception-message or stack-trace leak.
 */
export function renderSafeErrorPage(
  response: Response,
  statusCode: number,
  view: string,
  model: ErrorPageViewModel,
): void {
  if (response.headersSent) {
    response.end();
    return;
  }

  applySafeErrorHeaders(response);
  response.status(statusCode);

  try {
    response.render(view, { ...model }, (error: Error | null, html?: string) => {
      if (error || typeof html !== "string") {
        sendSafeErrorFallback(response, statusCode);
        return;
      }

      if (response.headersSent) {
        return;
      }

      response.type("html").send(html);
    });
  } catch {
    sendSafeErrorFallback(response, statusCode);
  }
}

export function sendSafeErrorJson(
  response: Response,
  statusCode: number,
  payload: Record<string, unknown>,
): void {
  if (response.headersSent) {
    response.end();
    return;
  }

  applySafeErrorHeaders(response);
  response.status(statusCode).json(payload);
}

/**
 * Last-resort response when the view engine itself is unavailable. It uses
 * only the fixed status copy, so it cannot disclose request data or internals.
 */
export function sendSafeErrorFallback(
  response: Response,
  statusCode: number,
): void {
  if (response.headersSent) {
    response.end();
    return;
  }

  const copy = safeErrorCopy(statusCode);
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(copy.title)}</title>
</head>
<body>
  <main>
    <h1>${escapeHtml(copy.title)}</h1>
    <p>${escapeHtml(copy.message)}</p>
    <p><a href="/">Go home</a></p>
  </main>
</body>
</html>`;

  applySafeErrorHeaders(response);
  response.status(statusCode).type("html").send(html);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}