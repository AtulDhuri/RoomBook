import { randomUUID } from "node:crypto";

import type { NextFunction, Request, Response } from "express";

export const REQUEST_ID_HEADER = "X-Request-Id";

interface RequestWithCorrelationId extends Request {
  requestId: string;
}

/**
 * Assigns a server-generated correlation ID to each request.
 *
 * Client-supplied request IDs are deliberately ignored so logs cannot be
 * polluted with caller-controlled values. The ID is exposed to downstream
 * handlers and returned in a response header for support correlation.
 */
export function assignRequestId(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  const requestId = randomUUID();

  (request as RequestWithCorrelationId).requestId = requestId;
  response.locals.requestId = requestId;
  response.setHeader(REQUEST_ID_HEADER, requestId);

  next();
}

export function getRequestId(request: Request): string | undefined {
  return (request as Partial<RequestWithCorrelationId>).requestId;
}