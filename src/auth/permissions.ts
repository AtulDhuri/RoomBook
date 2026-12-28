import { CustomDecorator, SetMetadata } from "@nestjs/common";

import { StaffRole } from "../staff/staff-account.entity";
import type { ResolvedSession } from "./session.service";

/**
 * Metadata key for the explicit permission policy attached to every route.
 *
 * A route with no policy is protected and denied. Public routes must opt in
 * with @Public().
 */
export const PERMISSION_METADATA_KEY =
  "room-booking-system/route-permission";

/** Short alias for callers that name the metadata after its purpose. */
export const PERMISSION_KEY = PERMISSION_METADATA_KEY;

/** Role names accepted by the Roles decorator. */
export type RoleName = StaffRole | "Admin" | "Staff";

export type PermissionAccess = "public" | "authenticated" | "roles";

/**
 * Server-side route permission policy.
 *
 * `allowRestricted` is only meaningful for authenticated policies. It is
 * explicitly enabled for the password-change and logout routes; all other
 * routes reject restricted sessions.
 */
export interface PermissionPolicy {
  readonly access: PermissionAccess;
  readonly roles: readonly StaffRole[];
  readonly allowRestricted: boolean;
}

export type Permission = PermissionPolicy;

export const ALL_STAFF_ROLES: readonly StaffRole[] = Object.freeze([
  StaffRole.Admin,
  StaffRole.Staff,
]);

export const ADMIN_ROLES: readonly StaffRole[] = Object.freeze([
  StaffRole.Admin,
]);

/**
 * The single permission map used by guards and navigation.
 *
 * Route decorators reference these canonical policies, and navigation entries
 * reference the same objects. There is no separate template-side role matrix.
 */
export const PERMISSION_MAP = Object.freeze({
  /** Any request, including a request with no session. */
  public: Object.freeze({
    access: "public",
    roles: Object.freeze([]) as readonly StaffRole[],
    allowRestricted: false,
  }),
  /** Any authenticated Admin or Staff session; restricted sessions denied. */
  authenticated: Object.freeze({
    access: "authenticated",
    roles: ALL_STAFF_ROLES,
    allowRestricted: false,
  }),
  /** Password change and logout: authenticated or restricted Admin/Staff. */
  restrictedSession: Object.freeze({
    access: "authenticated",
    roles: ALL_STAFF_ROLES,
    allowRestricted: true,
  }),
  /** Authenticated common pages available to both roles. */
  common: Object.freeze({
    access: "roles",
    roles: ALL_STAFF_ROLES,
    allowRestricted: false,
  }),
  /** Administrator-only operations. */
  admin: Object.freeze({
    access: "roles",
    roles: ADMIN_ROLES,
    allowRestricted: false,
  }),
} satisfies Record<string, PermissionPolicy>);

/** Alias used by callers that describe the map as a policy table. */
export const PERMISSION_POLICIES = PERMISSION_MAP;

export interface AuthenticatedOptions {
  /**
   * Permit a restricted session. Use only for password change and logout.
   * Defaults to false so a restricted session cannot reach other pages.
   */
  readonly allowRestricted?: boolean;
}

/**
 * Marks a route as public. Public routes still pass through session and CSRF
 * processing where applicable; they simply do not require an authenticated
 * account.
 */
export function Public(): CustomDecorator {
  return SetMetadata(PERMISSION_METADATA_KEY, PERMISSION_MAP.public);
}

/**
 * Marks a route as requiring an authenticated account.
 *
 * The optional restricted-session allowance must be explicit and is reserved
 * for the password-change and logout routes.
 */
export function Authenticated(
  options: AuthenticatedOptions | boolean = {},
): CustomDecorator {
  const allowRestricted =
    options === true ||
    (typeof options === "object" && options.allowRestricted === true);

  return SetMetadata(
    PERMISSION_METADATA_KEY,
    allowRestricted
      ? PERMISSION_MAP.restrictedSession
      : PERMISSION_MAP.authenticated,
  );
}

/**
 * Marks a route as requiring one of the supplied roles. Restricted sessions
 * are rejected even when their account role appears in the list; password
 * change and logout use Authenticated({ allowRestricted: true }) instead.
 *
 * Both StaffRole enum values and the equivalent string literals are accepted
 * so route declarations can stay readable.
 */
export function Roles(
  ...roles: Array<RoleName | readonly RoleName[]>
): CustomDecorator {
  return SetMetadata(
    PERMISSION_METADATA_KEY,
    permissionForRoles(flattenRoles(roles)),
  );
}

/**
 * Builds a canonical role policy. Admin-only and Admin-or-Staff policies use
 * the same objects as the navigation policy; custom role sets remain possible
 * without introducing a second permission matrix.
 */
export function permissionForRoles(
  roles: readonly RoleName[],
): PermissionPolicy {
  const normalized: StaffRole[] = [];

  for (const role of roles) {
    const value = normalizeRole(role);

    if (value !== null && !normalized.includes(value)) {
      normalized.push(value);
    }
  }

  if (
    normalized.length === 1 &&
    normalized[0] === StaffRole.Admin
  ) {
    return PERMISSION_MAP.admin;
  }

  if (
    normalized.length === 2 &&
    normalized.includes(StaffRole.Admin) &&
    normalized.includes(StaffRole.Staff)
  ) {
    return PERMISSION_MAP.common;
  }

  return Object.freeze({
    access: "roles",
    roles: Object.freeze([...normalized]),
    allowRestricted: false,
  });
}

export function normalizeRole(role: RoleName): StaffRole | null {
  if (role === StaffRole.Admin) {
    return StaffRole.Admin;
  }

  if (role === StaffRole.Staff) {
    return StaffRole.Staff;
  }

  return null;
}

/** A minimal authenticated principal used by guards and navigation. */
export interface PermissionSubject {
  readonly role: StaffRole;
  readonly restricted: boolean;
}

export type PermissionDecision =
  | "allow"
  | "unauthenticated"
  | "forbidden";

/**
 * Evaluates a route policy for an authenticated subject.
 *
 * A missing policy is never public: an anonymous request is unauthenticated,
 * and any authenticated request is forbidden. Public is the only policy that
 * permits anonymous access.
 */
export function evaluatePermissionForSubject(
  permission: PermissionPolicy | undefined,
  subject: PermissionSubject | null,
): PermissionDecision {
  if (permission?.access === "public") {
    return "allow";
  }

  if (subject === null) {
    return "unauthenticated";
  }

  if (permission === undefined) {
    return "forbidden";
  }

  if (subject.restricted && permission.allowRestricted !== true) {
    return "forbidden";
  }

  if (permission.access === "authenticated") {
    return permission.roles.length === 0 ||
      permission.roles.includes(subject.role)
      ? "allow"
      : "forbidden";
  }

  if (permission.access === "roles") {
    return permission.roles.includes(subject.role)
      ? "allow"
      : "forbidden";
  }

  return "forbidden";
}

/** Converts a resolved server-side session into an authorization subject. */
export function permissionSubjectFromSession(
  session: ResolvedSession | null | undefined,
): PermissionSubject | null {
  if (!isAuthenticatedSession(session)) {
    return null;
  }

  return {
    role: session.account.role,
    restricted: session.mode === "restricted",
  };
}

/** Evaluates a route policy against the resolved request session. */
export function evaluatePermission(
  permission: PermissionPolicy | undefined,
  session: ResolvedSession | null | undefined,
): PermissionDecision {
  return evaluatePermissionForSubject(
    permission,
    permissionSubjectFromSession(session),
  );
}

function flattenRoles(
  roles: readonly (RoleName | readonly RoleName[])[],
): RoleName[] {
  const flattened: RoleName[] = [];

  for (const entry of roles) {
    if (Array.isArray(entry)) {
      flattened.push(...entry);
    } else {
      flattened.push(entry as RoleName);
    }
  }

  return flattened;
}

function isAuthenticatedSession(
  session: ResolvedSession | null | undefined,
): session is ResolvedSession & {
  account: NonNullable<ResolvedSession["account"]>;
} {
  return (
    session !== null &&
    session !== undefined &&
    (session.mode === "authenticated" || session.mode === "restricted") &&
    session.staffAccountId !== null &&
    session.account !== null &&
    (session.account.role === StaffRole.Admin ||
      session.account.role === StaffRole.Staff)
  );
}