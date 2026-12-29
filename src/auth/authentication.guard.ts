import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request, Response } from "express";

import {
  evaluatePermission,
  PERMISSION_METADATA_KEY,
  PermissionPolicy,
} from "./permissions";
import { getRequestSession } from "./session.middleware";
import { refuseSignedOut } from "./session-return";
import { prefersJson } from "../common/http/safe-error";

/** HTTP methods that represent browser page reads. */
export const PROTECTED_PAGE_METHODS = Object.freeze([
  "GET",
  "HEAD",
] as const);

/**
 * Reads explicit permission metadata from the handler first and then the
 * controller. A missing policy is intentionally returned as undefined so the
 * guard can apply default denial.
 */
export function getRoutePermission(
  reflector: Reflector,
  context: ExecutionContext,
): PermissionPolicy | undefined {
  const handlerPermission = reflector.get<
    PermissionPolicy | undefined
  >(PERMISSION_METADATA_KEY, context.getHandler());

  if (handlerPermission !== undefined) {
    return handlerPermission;
  }

  return reflector.get<PermissionPolicy | undefined>(
    PERMISSION_METADATA_KEY,
    context.getClass(),
  );
}

/** True for GET and HEAD browser page requests. */
export function isProtectedPageRead(request: Request): boolean {
  const method =
    typeof request.method === "string"
      ? request.method.toUpperCase()
      : "";

  return (PROTECTED_PAGE_METHODS as readonly string[]).includes(method);
}

/**
 * Global authentication boundary.
 *
 * Session resolution has already run at the adapter level. This guard only
 * reads that server-side result and never trusts a role or account attribute
 * supplied by the browser. A public route is the sole anonymous exception.
 */
@Injectable()
export class AuthenticationGuard implements CanActivate {
  private readonly reflector: Reflector;

  constructor(reflector?: Reflector) {
    this.reflector = reflector ?? new Reflector();
  }

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const permission = getRoutePermission(this.reflector, context);
    const decision = evaluatePermission(
      permission,
      getRequestSession(request),
    );

    if (decision === "allow") {
      return true;
    }

    if (
      decision === "unauthenticated" &&
      (isProtectedPageRead(request) || prefersJson(request))
    ) {
      refuseSignedOut(request, response);
      return false;
    }

    // Missing metadata, role mismatches, and restricted-session escapes all
    // fail closed. The safe exception filter renders the generic 403 page.
    throw new ForbiddenException();
  }
}

/** Alias for callers that name the guard after its authentication purpose. */
export const AuthGuard = AuthenticationGuard;

// Route modules may import the permission API from the guard that enforces
// it. The canonical definitions live in permissions.ts.
export {
  Authenticated,
  PERMISSION_KEY,
  PERMISSION_MAP,
  PERMISSION_METADATA_KEY,
  Public,
  Roles,
} from "./permissions";
export type {
  Permission,
  PermissionDecision,
  PermissionPolicy,
  PermissionSubject,
} from "./permissions";