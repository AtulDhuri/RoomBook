import type { Request } from "express";

import type { LayoutViewModel } from "../common/views/view-models";
import { DEFAULT_PRODUCT_NAME } from "../common/views/handlebars-view";
import { StaffRole } from "../staff/staff-account.entity";
import type { CsrfSessionBinding, CsrfService } from "./csrf.service";
import { navigationForSession } from "./navigation-policy";
import { getRequestSession } from "./session.middleware";
import type { ResolvedSession } from "./session.service";

export function tryCreateCsrfToken(
  csrf: Pick<CsrfService, "createToken">,
  session: CsrfSessionBinding | null,
): string | undefined {
  if (session === null) {
    return undefined;
  }

  try {
    return csrf.createToken(session);
  } catch {
    return undefined;
  }
}

export function layoutForSession(
  session: ResolvedSession | null,
  currentPath: string,
  csrf: Pick<CsrfService, "createToken">,
): LayoutViewModel {
  const csrfToken = tryCreateCsrfToken(csrf, session);

  return {
    productName: DEFAULT_PRODUCT_NAME,
    displayName: session?.account?.displayName ?? "",
    role: session?.account?.role ?? StaffRole.Staff,
    navigation: navigationForSession(session, currentPath),
    ...(csrfToken !== undefined ? { csrfToken } : {}),
  };
}

export function layoutForRequest(
  request: Request,
  currentPath: string,
  csrf: Pick<CsrfService, "createToken">,
): LayoutViewModel {
  return layoutForSession(getRequestSession(request), currentPath, csrf);
}
