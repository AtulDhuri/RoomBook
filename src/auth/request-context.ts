import type { Request } from "express";

import { getRequestId } from "../common/http/request-id";
import { getRequestSession } from "./session.middleware";

export interface RequestMetadata {
  readonly sourceIp: string;
  readonly requestId: string | undefined;
}

export interface RequestActorContext extends RequestMetadata {
  readonly actorStaffAccountId: string | null;
  readonly actorLoginIdentifier: null;
}

export function sourceIpForRequest(request: Request): string {
  return request.ip ?? request.socket?.remoteAddress ?? "unknown";
}

export function requestMetadata(request: Request): RequestMetadata {
  return {
    sourceIp: sourceIpForRequest(request),
    requestId: getRequestId(request),
  };
}

export function actorContextForRequest(request: Request, actorStaffAccountId?: string): RequestActorContext {
  return {
    actorStaffAccountId: actorStaffAccountId ?? getRequestSession(request)?.staffAccountId ?? null,
    actorLoginIdentifier: null,
    ...requestMetadata(request),
  };
}

export function requireAuthenticatedStaffAccountId(request: Request, errorFactory: () => Error): string {
  const session = getRequestSession(request);

  if (session === null || typeof session.staffAccountId !== "string" || session.staffAccountId.trim().length === 0) {
    throw errorFactory();
  }

  return session.staffAccountId;
}
