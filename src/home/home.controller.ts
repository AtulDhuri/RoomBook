import {
  Controller,
  ForbiddenException,
  Get,
  Query,
  Render,
  Req,
  UseInterceptors,
} from "@nestjs/common";
import type { Request } from "express";

import { CsrfService } from "../auth/csrf.service";
import { navigationForSession } from "../auth/navigation-policy";
import { Roles } from "../auth/permissions";
import { getRequestSession } from "../auth/session.middleware";
import { SessionMode } from "../auth/session-record.entity";
import { DEFAULT_PRODUCT_NAME } from "../common/views/handlebars-view";
import {
  FeedbackViewModel,
  NavigationItem,
} from "../common/views/view-models";
import { DashboardInterceptor } from "../dashboard/dashboard.interceptors";
import { StaffRole } from "../staff/staff-account.entity";

/** The authenticated landing route. */
export const HOME_ROUTE = "/";
export const HOME_VIEW = "home/index";
export const HOME_PAGE_TITLE = "Dashboard";

/** Landing destinations that already have explicit server-side permissions. */
export const HOME_ACTIONS = Object.freeze({
  staff: "/staff",
  password: "/account/password",
  availability: "/bookings/availability",
  newBooking: "/bookings/new",
  walkInBooking: "/bookings/walk-in",
  guests: "/guests",
  rooms: "/rooms",
  cancellationPolicies: "/cancellation-policies",
} as const);

/** Fixed post/redirect/get notices. Query text is never rendered. */
export const HOME_NOTICES = Object.freeze({
  "password-changed": "Your password has been changed.",
} as const);

export type HomeNotice = keyof typeof HOME_NOTICES;

export interface LandingAction {
  readonly label: string;
  readonly href: string;
}

export interface HomePageModel {
  readonly productName: string;
  readonly pageTitle: string;
  readonly pageHeading: string;
  readonly pageIntro: string;
  readonly displayName: string;
  readonly role: StaffRole;
  readonly navigation: NavigationItem[];
  readonly csrfToken?: string;
  readonly feedback?: FeedbackViewModel;
  readonly primaryAction: LandingAction;
  readonly secondaryActions: readonly LandingAction[];
}

function isHomeNotice(value: unknown): value is HomeNotice {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(HOME_NOTICES, value)
  );
}

/**
 * Role-specific landing actions. Each landing page has exactly one dominant
 * primary action; every other action is rendered as secondary.
 */
export function landingActionsForRole(role: StaffRole): {
  primaryAction: LandingAction;
  secondaryActions: LandingAction[];
} {
  /** Phase 2 destinations available to both Admin and Staff. */
  const commonActions: LandingAction[] = [
    { label: "Check availability", href: HOME_ACTIONS.availability },
    { label: "New advance booking", href: HOME_ACTIONS.newBooking },
    { label: "New walk-in booking", href: HOME_ACTIONS.walkInBooking },
    { label: "Guests", href: HOME_ACTIONS.guests },
  ];

  if (role === StaffRole.Admin) {
    return {
      primaryAction: {
        label: "Manage staff",
        href: HOME_ACTIONS.staff,
      },
      secondaryActions: [
        {
          label: "Change password",
          href: HOME_ACTIONS.password,
        },
        ...commonActions,
        { label: "Rooms", href: HOME_ACTIONS.rooms },
        {
          label: "Cancellation policies",
          href: HOME_ACTIONS.cancellationPolicies,
        },
      ],
    };
  }

  return {
    primaryAction: {
      label: "Change password",
      href: HOME_ACTIONS.password,
    },
    secondaryActions: commonActions,
  };
}

/**
 * Authenticated landing page for both Phase 1 roles.
 *
 * The explicit @Roles metadata is the route's permission contract. Navigation
 * is derived from the same server-side permission map used by the guards, so
 * Staff never receive Administrator destinations.
 */
@Controller()
export class HomeController {
  constructor(
    private readonly csrf: CsrfService = new CsrfService(),
  ) {}

  @Get()
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render(HOME_VIEW)
  @UseInterceptors(DashboardInterceptor)
  landing(
    @Req() request: Request,
    @Query("notice") notice?: unknown,
  ): HomePageModel {
    const session = getRequestSession(request);

    if (
      session === null ||
      session.staffAccountId === null ||
      session.account === null ||
      session.mode !== SessionMode.Authenticated
    ) {
      throw new ForbiddenException();
    }

    const role = session.account.role;
    const actions = landingActionsForRole(role);
    const csrfToken = this.csrfToken(request);

    return {
      productName: DEFAULT_PRODUCT_NAME,
      pageTitle: HOME_PAGE_TITLE,
      pageHeading: HOME_PAGE_TITLE,
      pageIntro: "Choose what you need to do.",
      displayName: session.account.displayName,
      role,
      navigation: navigationForSession(session, HOME_ROUTE),
      ...(csrfToken !== undefined ? { csrfToken } : {}),
      ...(isHomeNotice(notice)
        ? {
            feedback: {
              kind: "success" as const,
              text: HOME_NOTICES[notice],
            },
          }
        : {}),
      primaryAction: actions.primaryAction,
      secondaryActions: actions.secondaryActions,
    };
  }

  private csrfToken(request: Request): string | undefined {
    const session = getRequestSession(request);

    if (session === null) {
      return undefined;
    }

    try {
      return this.csrf.createToken(session);
    } catch {
      return undefined;
    }
  }
}

/** Alias for callers that name the landing page after its route purpose. */
export { HomeController as LandingController };
export { HOME_VIEW as LANDING_VIEW };
export { HOME_ROUTE as LANDING_ROUTE };
export type { HomePageModel as LandingPageModel };