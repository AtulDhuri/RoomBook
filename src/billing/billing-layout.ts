import { navigationForSession } from "../auth/navigation-policy";
import type { ResolvedSession } from "../auth/session.service";
import { DEFAULT_PRODUCT_NAME } from "../common/views/handlebars-view";
import type { LayoutViewModel } from "../common/views/view-models";
import { StaffRole } from "../staff/staff-account.entity";

/** Builds the strict layout model used by billing pages. */
export function billingLayout(
  session: ResolvedSession | null,
  currentPath: string,
  csrfToken: string,
): LayoutViewModel {
  return {
    productName: DEFAULT_PRODUCT_NAME,
    displayName: session?.account?.displayName ?? "",
    role: session?.account?.role ?? StaffRole.Staff,
    navigation: navigationForSession(session, currentPath),
    csrfToken,
  };
}
