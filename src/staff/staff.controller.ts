import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Render,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";

import { getRequestId } from "../common/http/request-id";
import {
  paginate,
  PaginationViewModel,
  parsePagination,
} from "../common/pagination";
import { DEFAULT_PRODUCT_NAME } from "../common/views/handlebars-view";
import {
  FeedbackViewModel,
  NavigationItem,
} from "../common/views/view-models";
import { CsrfProtected } from "../auth/csrf.guard";
import { CsrfService } from "../auth/csrf.service";
import { navigationForSession } from "../auth/navigation-policy";
import { Roles } from "../auth/permissions";
import { getRequestSession } from "../auth/session.middleware";
import {
  STAFF_ACCOUNT_ACTIONS,
  StaffAccountAction,
  assertStaffUpdateIntentFields,
  parseCreateStaffAccountDto,
  parseStaffAccountId,
  parseStaffPasswordResetDto,
  parseUpdateStaffAccountDto,
  UpdateStaffAccountDto,
} from "./staff-account.dto";
import {
  AccountStatus,
  StaffAccount,
  StaffRole,
} from "./staff-account.entity";
import {
  StaffAccountActorContext,
  StaffAccountConfirmationRequiredError,
  StaffAccountService,
  StaffAccountView,
  StaffConfirmationAction,
} from "./staff.service";

/** Root-relative controller path. Every route is Admin-only. */
export const STAFF_ACCOUNT_ROUTE = "staff";
export const STAFF_ACCOUNT_BASE_PATH = `/${STAFF_ACCOUNT_ROUTE}`;

/** View names are completed by the staff-account view task. */
export const STAFF_ACCOUNT_VIEWS = Object.freeze({
  list: "staff/list",
  new: "staff/new",
  edit: "staff/edit",
  confirmation: "staff/confirm",
} as const);

/** Fixed post/redirect/get notices. Query values never become display text. */
export const STAFF_ACCOUNT_NOTICES = Object.freeze({
  "staff-created": "Staff member added.",
  "staff-updated": "Staff member details saved.",
  "staff-password-reset": "New initial password saved.",
  "staff-cancelled": "No changes were made.",
} as const);

export type StaffAccountNotice =
  keyof typeof STAFF_ACCOUNT_NOTICES;

interface StaffAccountLayoutModel {
  readonly productName: string;
  readonly displayName: string;
  readonly role: StaffRole;
  readonly navigation: NavigationItem[];
  readonly csrfToken?: string;
}

export interface StaffAccountListPageModel
  extends StaffAccountLayoutModel {
  readonly pageTitle: string;
  readonly accounts: readonly StaffAccountView[];
  readonly pagination: PaginationViewModel;
  readonly feedback?: FeedbackViewModel;
}

export interface StaffAccountFormPageModel
  extends StaffAccountLayoutModel {
  readonly pageTitle: string;
  readonly account?: StaffAccountView;
  readonly form: {
    readonly loginIdentifier?: string;
    readonly displayName?: string;
    readonly role: StaffRole;
    readonly status: AccountStatus;
  };
}

export interface StaffConfirmationViewModel {
  readonly action: StaffConfirmationAction | "account_change";
  readonly title: string;
  readonly consequence: string;
  readonly confirmLabel: string;
  readonly cancelLabel: "Cancel";
  readonly confirmIntent: StaffAccountAction;
  readonly cancelIntent: typeof STAFF_ACCOUNT_ACTIONS.Cancel;
  readonly requiresPassword: boolean;
}

export interface StaffAccountConfirmationPageModel
  extends StaffAccountLayoutModel {
  readonly pageTitle: string;
  readonly account: StaffAccountView;
  readonly confirmation: StaffConfirmationViewModel;
  readonly form: {
    readonly displayName?: string;
    readonly role?: StaffRole;
    readonly status?: AccountStatus;
  };
}

const CONFIRMATION_COPY: Readonly<
  Record<
    StaffConfirmationAction | "account_change",
    {
      title: string;
      consequence: string;
      confirmLabel: string;
    }
  >
> = Object.freeze({
  deactivation: Object.freeze({
    title: "Deactivate this staff member?",
    consequence:
      "They will no longer be able to sign in, and their current sessions will end.",
    confirmLabel: "Deactivate staff member",
  }),
  demotion: Object.freeze({
    title: "Remove administrator access?",
    consequence:
      "They will lose administrator access, and their current sessions will end.",
    confirmLabel: "Remove administrator access",
  }),
  password_reset: Object.freeze({
    title: "Set a new initial password?",
    consequence:
      "They will be signed out and must change this password the next time they sign in.",
    confirmLabel: "Set new initial password",
  }),
  account_change: Object.freeze({
    title: "Confirm this account change?",
    consequence:
      "The staff member's access will change, and their current sessions will end.",
    confirmLabel: "Confirm changes",
  }),
});

function isStaffAccountNotice(
  value: unknown,
): value is StaffAccountNotice {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(STAFF_ACCOUNT_NOTICES, value)
  );
}

function accountStatus(account: StaffAccountView): AccountStatus {
  return account.status;
}

function confirmationAction(
  actions: readonly StaffConfirmationAction[],
): StaffConfirmationAction | "account_change" {
  return actions.length === 1 ? actions[0] : "account_change";
}

/**
 * Administrator-only staff account pages and form endpoints.
 *
 * The controller deliberately delegates all writes to StaffAccountService.
 * Route handlers first parse strict DTOs, then resolve an explicit action
 * intent. Unconfirmed disruptive intents stop at a rendered confirmation
 * model and never reach the service's mutation methods.
 */
@Controller(STAFF_ACCOUNT_ROUTE)
export class StaffController {
  constructor(
    private readonly staffAccounts: StaffAccountService,
    private readonly csrf: CsrfService,
  ) {}

  @Get()
  @Roles(StaffRole.Admin)
  @Render(STAFF_ACCOUNT_VIEWS.list)
  async list(
    @Req() request: Request,
    @Query() query: Readonly<Record<string, unknown>>,
  ): Promise<StaffAccountListPageModel> {
    const accounts = await this.staffAccounts.listAccounts();
    const paginated = paginate(accounts, parsePagination(query), {
      basePath: STAFF_ACCOUNT_BASE_PATH,
      label: "Staff members",
    });
    const notice = query.notice;
    const model: StaffAccountListPageModel = {
      ...this.layoutModel(request, STAFF_ACCOUNT_BASE_PATH),
      pageTitle: "Staff members",
      accounts: paginated.items,
      pagination: paginated.pagination,
    };

    if (isStaffAccountNotice(notice)) {
      return {
        ...model,
        feedback: {
          kind: "success",
          text: STAFF_ACCOUNT_NOTICES[notice],
        },
      };
    }

    return model;
  }

  @Get("/new")
  @Roles(StaffRole.Admin)
  @Render(STAFF_ACCOUNT_VIEWS.new)
  newAccount(@Req() request: Request): StaffAccountFormPageModel {
    return {
      ...this.layoutModel(request, `${STAFF_ACCOUNT_BASE_PATH}/new`),
      pageTitle: "Add staff member",
      form: {
        loginIdentifier: "",
        displayName: "",
        role: StaffRole.Staff,
        status: "active",
      },
    };
  }

  @Post()
  @Roles(StaffRole.Admin)
  @CsrfProtected()
  async create(
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const dto = parseCreateStaffAccountDto(body);

    await this.staffAccounts.createAccount(
      {
        loginIdentifier: dto.loginIdentifier,
        displayName: dto.displayName,
        role: dto.role,
        initialPassword: dto.initialPassword,
      },
      this.actorContext(request),
    );

    this.redirect(response, "staff-created");
  }

  @Get("/:id/edit")
  @Roles(StaffRole.Admin)
  @Render(STAFF_ACCOUNT_VIEWS.edit)
  async edit(
    @Param("id") rawId: string,
    @Req() request: Request,
  ): Promise<StaffAccountFormPageModel> {
    const accountId = parseStaffAccountId(rawId);
    const account = await this.staffAccounts.getAccount(accountId);

    return {
      ...this.layoutModel(
        request,
        `${STAFF_ACCOUNT_BASE_PATH}/${account.id}/edit`,
      ),
      pageTitle: "Edit staff member",
      account,
      form: {
        loginIdentifier: account.loginIdentifier,
        displayName: account.displayName,
        role: account.role,
        status: accountStatus(account),
      },
    };
  }

  @Post("/:id")
  @Roles(StaffRole.Admin)
  @CsrfProtected()
  async update(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const accountId = parseStaffAccountId(rawId);
    const dto = parseUpdateStaffAccountDto(body);
    assertStaffUpdateIntentFields(dto);

    if (dto.intent === STAFF_ACCOUNT_ACTIONS.Cancel) {
      this.redirect(response, "staff-cancelled");
      return;
    }

    switch (dto.intent) {
      case STAFF_ACCOUNT_ACTIONS.Save:
        await this.saveStaffDetails(accountId, dto, request, response);
        return;

      case STAFF_ACCOUNT_ACTIONS.Activate:
        await this.staffAccounts.updateAccount(
          accountId,
          { status: "active" },
          this.actorContext(request),
        );
        this.redirect(response, "staff-updated");
        return;

      case STAFF_ACCOUNT_ACTIONS.Deactivate:
        await this.renderDeactivationConfirmation(
          accountId,
          request,
          response,
        );
        return;

      case STAFF_ACCOUNT_ACTIONS.ConfirmDeactivation:
        await this.staffAccounts.updateAccount(
          accountId,
          { status: "deactivated", confirmed: true },
          this.actorContext(request),
          { confirmed: true },
        );
        this.redirect(response, "staff-updated");
        return;

      case STAFF_ACCOUNT_ACTIONS.Demote:
        await this.renderDemotionConfirmation(
          accountId,
          request,
          response,
        );
        return;

      case STAFF_ACCOUNT_ACTIONS.ConfirmDemotion:
        await this.staffAccounts.updateAccount(
          accountId,
          { role: StaffRole.Staff, confirmed: true },
          this.actorContext(request),
          { confirmed: true },
        );
        this.redirect(response, "staff-updated");
        return;

      case STAFF_ACCOUNT_ACTIONS.ConfirmUpdate:
        await this.staffAccounts.updateAccount(
          accountId,
          this.updateCommand(dto, true),
          this.actorContext(request),
          { confirmed: true },
        );
        this.redirect(response, "staff-updated");
        return;
    }
  }

  @Post("/:id/password")
  @Roles(StaffRole.Admin)
  @CsrfProtected()
  async resetPassword(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const accountId = parseStaffAccountId(rawId);
    const dto = parseStaffPasswordResetDto(body);

    if (dto.intent === STAFF_ACCOUNT_ACTIONS.Cancel) {
      this.redirect(response, "staff-cancelled");
      return;
    }

    if (dto.intent === STAFF_ACCOUNT_ACTIONS.ConfirmPasswordReset) {
      await this.staffAccounts.resetInitialPassword(
        accountId,
        {
          newPassword: dto.newPassword,
          confirmed: true,
        },
        this.actorContext(request),
        { confirmed: true },
      );
      this.redirect(response, "staff-password-reset");
      return;
    }

    const account = await this.staffAccounts.getAccount(accountId);
    this.renderConfirmation(response, request, account, {
      action: "password_reset",
      confirmIntent: STAFF_ACCOUNT_ACTIONS.ConfirmPasswordReset,
      requiresPassword: true,
    });
  }

  private async saveStaffDetails(
    accountId: string,
    dto: UpdateStaffAccountDto,
    request: Request,
    response: Response,
  ): Promise<void> {
    const target = await this.staffAccounts.getAccount(accountId);
    const nextRole = dto.hasRole ? dto.role : target.role;
    const nextStatus = dto.hasStatus ? dto.status : target.status;
    const actions: StaffConfirmationAction[] = [];

    if (
      target.role === StaffRole.Admin &&
      nextRole === StaffRole.Staff
    ) {
      actions.push("demotion");
    }

    if (target.isActive && nextStatus === "deactivated") {
      actions.push("deactivation");
    }

    if (actions.length > 0) {
      const onlyStatusChange =
        !dto.hasDisplayName &&
        !dto.hasRole &&
        dto.hasStatus;
      const onlyRoleChange =
        !dto.hasDisplayName &&
        !dto.hasStatus &&
        dto.hasRole;
      const confirmIntent =
        actions.length === 1 && onlyStatusChange
          ? STAFF_ACCOUNT_ACTIONS.ConfirmDeactivation
          : actions.length === 1 && onlyRoleChange
            ? STAFF_ACCOUNT_ACTIONS.ConfirmDemotion
            : STAFF_ACCOUNT_ACTIONS.ConfirmUpdate;

      this.renderConfirmation(response, request, target, {
        action: confirmationAction(actions),
        confirmIntent,
        form: {
          ...(dto.hasDisplayName
            ? { displayName: dto.displayName }
            : {}),
          ...(dto.hasRole ? { role: dto.role } : {}),
          ...(dto.hasStatus ? { status: dto.status } : {}),
        },
      });
      return;
    }

    try {
      await this.staffAccounts.updateAccount(
        accountId,
        this.updateCommand(dto, false),
        this.actorContext(request),
      );
    } catch (error) {
      if (!(error instanceof StaffAccountConfirmationRequiredError)) {
        throw error;
      }

      // A concurrent account change made this save disruptive. The service
      // rolled back before throwing; render the required confirmation now.
      const current = await this.staffAccounts.getAccount(accountId);
      this.renderConfirmation(response, request, current, {
        action: confirmationAction(error.actions),
        confirmIntent: STAFF_ACCOUNT_ACTIONS.ConfirmUpdate,
        form: {
          ...(dto.hasDisplayName
            ? { displayName: dto.displayName }
            : {}),
          ...(dto.hasRole ? { role: dto.role } : {}),
          ...(dto.hasStatus ? { status: dto.status } : {}),
        },
      });
      return;
    }

    this.redirect(response, "staff-updated");
  }

  private async renderDeactivationConfirmation(
    accountId: string,
    request: Request,
    response: Response,
  ): Promise<void> {
    const account = await this.staffAccounts.getAccount(accountId);

    if (!account.isActive) {
      this.redirect(response, "staff-updated");
      return;
    }

    this.renderConfirmation(response, request, account, {
      action: "deactivation",
      confirmIntent: STAFF_ACCOUNT_ACTIONS.ConfirmDeactivation,
      form: { status: "deactivated" },
    });
  }

  private async renderDemotionConfirmation(
    accountId: string,
    request: Request,
    response: Response,
  ): Promise<void> {
    const account = await this.staffAccounts.getAccount(accountId);

    if (account.role !== StaffRole.Admin) {
      this.redirect(response, "staff-updated");
      return;
    }

    this.renderConfirmation(response, request, account, {
      action: "demotion",
      confirmIntent: STAFF_ACCOUNT_ACTIONS.ConfirmDemotion,
      form: { role: StaffRole.Staff },
    });
  }

  private renderConfirmation(
    response: Response,
    request: Request,
    account: StaffAccountView,
    options: {
      readonly action: StaffConfirmationAction | "account_change";
      readonly confirmIntent: StaffAccountAction;
      readonly requiresPassword?: boolean;
      readonly form?: StaffAccountConfirmationPageModel["form"];
    },
  ): void {
    const copy = CONFIRMATION_COPY[options.action];
    const model: StaffAccountConfirmationPageModel = {
      ...this.layoutModel(
        request,
        `${STAFF_ACCOUNT_BASE_PATH}/${account.id}/edit`,
      ),
      pageTitle: copy.title,
      account,
      confirmation: {
        action: options.action,
        title: copy.title,
        consequence: copy.consequence,
        confirmLabel: copy.confirmLabel,
        cancelLabel: "Cancel",
        confirmIntent: options.confirmIntent,
        cancelIntent: STAFF_ACCOUNT_ACTIONS.Cancel,
        requiresPassword: options.requiresPassword === true,
      },
      form: options.form ?? {},
    };

    response.status(200);
    response.render(STAFF_ACCOUNT_VIEWS.confirmation, model);
  }

  private updateCommand(
    dto: UpdateStaffAccountDto,
    confirmed: boolean,
  ) {
    return {
      ...(dto.hasDisplayName
        ? { displayName: dto.displayName }
        : {}),
      ...(dto.hasRole ? { role: dto.role } : {}),
      ...(dto.hasStatus ? { status: dto.status } : {}),
      confirmed,
    };
  }

  private actorContext(request: Request): StaffAccountActorContext {
    const session = getRequestSession(request);

    return {
      actorStaffAccountId: session?.staffAccountId ?? null,
      actorLoginIdentifier: null,
      sourceIp:
        request.ip ??
        request.socket?.remoteAddress ??
        "unknown",
      requestId: getRequestId(request),
    };
  }

  private layoutModel(
    request: Request,
    currentPath: string,
  ): StaffAccountLayoutModel {
    const session = getRequestSession(request);
    const csrfToken = this.csrfToken(request);

    return {
      productName: DEFAULT_PRODUCT_NAME,
      displayName: session?.account?.displayName ?? "",
      role: session?.account?.role ?? StaffRole.Staff,
      navigation: navigationForSession(session, currentPath),
      ...(csrfToken !== undefined ? { csrfToken } : {}),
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

  private redirect(
    response: Response,
    notice: StaffAccountNotice,
  ): void {
    response.redirect(
      303,
      `${STAFF_ACCOUNT_BASE_PATH}?notice=${encodeURIComponent(notice)}`,
    );
  }
}

// Keep the entity import tied to the same persistence type used by the
// service-level view projection. This also makes the controller's allowed
// role/status vocabulary explicit to readers.
export type StaffControllerAccount = StaffAccount;

/** Alias used by module and route registration code. */
export { StaffController as StaffAccountController };