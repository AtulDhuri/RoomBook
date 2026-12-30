import type { NavigationItem } from "../common/views/view-models";
import {
  evaluatePermissionForSubject,
  normalizeRole,
  PERMISSION_MAP,
  permissionSubjectFromSession,
  PermissionPolicy,
  PermissionSubject,
  RoleName,
} from "./permissions";
import type { ResolvedSession } from "./session.service";

export interface NavigationPermissionEntry {
  readonly label: string;
  readonly href: string;
  readonly permission: PermissionPolicy;
}

/**
 * Navigation policy derived from the same PERMISSION_MAP objects used by the
 * authentication and roles guards. Adding a navigation destination therefore
 * requires an explicit server-side permission; template conditionals are not
 * an authorization boundary.
 */
export const NAVIGATION_PERMISSION_MAP: readonly NavigationPermissionEntry[] =
  Object.freeze([
    Object.freeze({
      label: "Dashboard",
      href: "/",
      permission: PERMISSION_MAP.common,
    }),
    Object.freeze({
      label: "Rooms",
      href: "/rooms",
      permission: PERMISSION_MAP.admin,
    }),
    Object.freeze({
      label: "Bookings",
      href: "/bookings",
      permission: PERMISSION_MAP.common,
    }),
    Object.freeze({
      label: "Guests",
      href: "/guests",
      permission: PERMISSION_MAP.common,
    }),
    Object.freeze({
      label: "Payments",
      href: "/payments",
      permission: PERMISSION_MAP.common,
    }),
    Object.freeze({
      label: "Settings",
      href: "/settings",
      permission: PERMISSION_MAP.admin,
    }),
    Object.freeze({
      label: "Staff",
      href: "/staff",
      permission: PERMISSION_MAP.admin,
    }),
    Object.freeze({
      label: "Cancellation policies",
      href: "/cancellation-policies",
      permission: PERMISSION_MAP.admin,
    }),
    Object.freeze({
      label: "Activity log",
      href: "/activity-log",
      permission: PERMISSION_MAP.admin,
    }),
    Object.freeze({
      label: "CA Reports",
      href: "/reports/ca",
      permission: PERMISSION_MAP.admin,
    }),
    Object.freeze({
      label: "Change password",
      href: "/account/password",
      permission: PERMISSION_MAP.restrictedSession,
    }),
    Object.freeze({
      label: "Sign out",
      href: "/logout",
      permission: PERMISSION_MAP.restrictedSession,
    }),
  ]);

/** Alias for callers that name the policy after its output. */
export const NAVIGATION_POLICY = NAVIGATION_PERMISSION_MAP;

/**
 * Returns the destinations permitted for a resolved session. Anonymous and
 * invalid sessions receive no authenticated navigation.
 */
export function navigationForSession(
  session: ResolvedSession | null | undefined,
  currentPath = "",
): NavigationItem[] {
  return buildNavigation(
    permissionSubjectFromSession(session),
    currentPath,
  );
}

/** Returns the destinations permitted for a role. */
export function navigationForRole(
  role: RoleName | null | undefined,
  currentPath = "",
  restricted = false,
): NavigationItem[] {
  if (role === null || role === undefined) {
    return [];
  }

  const normalized = normalizeRole(role);

  if (normalized === null) {
    return [];
  }

  return buildNavigation(
    { role: normalized, restricted: restricted === true },
    currentPath,
  );
}

/**
 * Builds role-permitted navigation with current-page indication.
 *
 * `Sign out` is exposed as the navigation representation of the logout
 * destination; the layout renders it as a CSRF-protected form.
 */
export function buildNavigation(
  subject: PermissionSubject | null,
  currentPath = "",
): NavigationItem[] {
  if (subject === null) {
    return [];
  }

  const activePath = normalizeNavigationPath(currentPath);
  const items: NavigationItem[] = [];

  for (const entry of NAVIGATION_PERMISSION_MAP) {
    if (
      evaluatePermissionForSubject(entry.permission, subject) !==
      "allow"
    ) {
      continue;
    }

    items.push({
      label: entry.label,
      href: entry.href,
      active: isActiveNavigationPath(activePath, entry.href),
    });
  }

  return items;
}

/** Returns true when the current page is the destination or one of its children. */
export function isActiveNavigationPath(
  currentPath: string,
  href: string,
): boolean {
  const path = normalizeNavigationPath(currentPath);
  const destination = normalizeNavigationPath(href);

  if (destination === "/") {
    return path === "/";
  }

  return path === destination || path.startsWith(`${destination}/`);
}

function normalizeNavigationPath(path: string): string {
  const raw =
    typeof path === "string" && path.length > 0 ? path : "/";
  const withoutQuery = raw.split(/[?#]/, 1)[0] || "/";
  let decoded = withoutQuery;

  try {
    decoded = decodeURIComponent(withoutQuery);
  } catch {
    // Navigation only marks the current page. A malformed path remains
    // non-matching rather than being decoded into a different destination.
  }

  const lowered = decoded.toLowerCase();

  if (lowered.length > 1) {
    return lowered.replace(/\/+$/, "") || "/";
  }

  return lowered || "/";
}