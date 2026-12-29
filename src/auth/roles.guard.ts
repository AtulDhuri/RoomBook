import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request, Response } from "express";

import {
  getRoutePermission,
  isProtectedPageRead,
} from "./authentication.guard";
import { evaluatePermission } from "./permissions";
import { getRequestSession } from "./session.middleware";
import { refuseSignedOut } from "./session-return";
import { prefersJson } from "../common/http/safe-error";

/**
 * Global role-authorization boundary.
 *
 * The authentication guard has already established the server-side session
 * state. This guard independently evaluates the same route permission policy
 * so a route registered without AuthenticationGuard is still fail-closed.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  private readonly reflector: Reflector;

  constructor(reflector?: Reflector) {
    this.reflector = reflector ?? new Reflector();
  }

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const permission = getRoutePermission(this.reflector, context);

    if (permission?.access === "public") {
      return true;
    }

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

    throw new ForbiddenException();
  }
}

/** Alias for callers that name the guard after role authorization. */
export const RoleGuard = RolesGuard;
export const AuthorizationGuard = RolesGuard;

// Convenience re-exports for route modules that keep guard imports together.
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