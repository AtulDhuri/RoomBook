import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  Logger,
} from "@nestjs/common";
import type { Request, Response } from "express";

import { getRequestId } from "./request-id";
import {
  buildErrorPageModel,
  buildSafeErrorPayload,
  extractRetryAfter,
  prefersJson,
  resolveErrorStatus,
  safeErrorCopy,
} from "./safe-error";
import {
  renderSafeErrorPage,
  sendSafeErrorJson,
} from "./safe-error-renderer";

/**
 * Single browser-safe exception boundary for Phase 1.
 *
 * - 400/409/422 keep only field-level validation messages and non-sensitive
 *   form values, with password/token/cookie/session values removed.
 * - 401 uses the fixed generic login failure copy.
 * - 403/404 use their generic Phase 1 pages.
 * - 429 keeps the status (and any Retry-After header already set).
 * - 500 and every unknown failure use the generic 500 page in all
 *   environments. No exception message, stack, SQL, environment value,
 *   password, token, cookie, or request body is rendered or logged.
 */
@Catch()
export class SafeHttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(SafeHttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== "http") {
      return;
    }

    const http = host.switchToHttp();
    const request = http.getRequest<Request | undefined>();
    const response = http.getResponse<Response | undefined>();

    if (!request || !response) {
      return;
    }

    const statusCode = resolveErrorStatus(exception);

    if (statusCode >= 500) {
      this.logRedactedFailure(request, statusCode);
    }

    if (response.headersSent) {
      response.end();
      return;
    }

    if (statusCode === 429 && !response.getHeader("Retry-After")) {
      const retryAfter = extractRetryAfter(exception);
      if (retryAfter) {
        response.setHeader("Retry-After", retryAfter);
      }
    }

    if (prefersJson(request)) {
      sendSafeErrorJson(
        response,
        statusCode,
        buildSafeErrorPayload(statusCode, exception, request),
      );
      return;
    }

    const copy = safeErrorCopy(statusCode);
    const model = buildErrorPageModel(statusCode, exception, request);

    renderSafeErrorPage(response, statusCode, copy.view, model);
  }

  private logRedactedFailure(request: Request, statusCode: number): void {
    this.logger.error(
      JSON.stringify({
        event: "request_error",
        requestId: getRequestId(request) ?? "unavailable",
        statusCode,
      }),
    );
  }
}