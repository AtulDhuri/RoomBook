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

import { CsrfProtected } from "../auth/csrf.guard";
import { CsrfService } from "../auth/csrf.service";
import { navigationForSession } from "../auth/navigation-policy";
import { Roles } from "../auth/permissions";
import { getRequestSession } from "../auth/session.middleware";
import { getRequestId } from "../common/http/request-id";
import {
  paginate,
  PaginationViewModel,
  parsePagination,
} from "../common/pagination";
import {
  DEFAULT_PRODUCT_NAME,
  formatInrAmount,
} from "../common/views/handlebars-view";
import {
  FeedbackViewModel,
  NavigationItem,
} from "../common/views/view-models";
import { StaffRole } from "../staff/staff-account.entity";
import {
  parseCancellationPolicyDefaultDto,
  parseCancellationPolicyId,
  parseCancellationPolicyStatusDto,
  parseCreateCancellationPolicyDto,
  parseUpdateCancellationPolicyDto,
} from "./cancellation-policy.dto";
import {
  CancellationPolicyActorContext,
  CancellationPolicyService,
  CancellationPolicyView,
} from "./cancellation-policy.service";

/** Root-relative controller path. Every route is Administrator-only. */
export const CANCELLATION_POLICY_ROUTE =
  "cancellation-policies";
export const CANCELLATION_POLICY_BASE_PATH =
  `/${CANCELLATION_POLICY_ROUTE}`;

export const CANCELLATION_POLICY_VIEWS = Object.freeze({
  list: "cancellation-policies/list",
  form: "cancellation-policies/form",
} as const);

/** Fixed post/redirect/get notices. Query values never become display text. */
export const CANCELLATION_POLICY_NOTICES = Object.freeze({
  "policy-created": "Cancellation policy added.",
  "policy-updated": "Cancellation policy saved.",
  "policy-deactivated": "Cancellation policy deactivated.",
  "policy-reactivated": "Cancellation policy reactivated.",
  "policy-default-changed": "Default cancellation policy changed.",
} as const);

export type CancellationPolicyNotice =
  keyof typeof CANCELLATION_POLICY_NOTICES;

interface CancellationPolicyLayoutModel {
  readonly productName: string;
  readonly displayName: string;
  readonly role: StaffRole;
  readonly navigation: NavigationItem[];
  readonly csrfToken?: string;
}

/** Safe, preformatted policy row. Every value is rendered as escaped text. */
export interface CancellationPolicyRow {
  readonly id: string;
  readonly name: string;
  readonly cutoffDays: number;
  readonly lateChargeType: string;
  readonly lateChargeDisplay: string;
  readonly isDefault: boolean;
  readonly isActive: boolean;
}

export interface CancellationPolicyListPageModel
  extends CancellationPolicyLayoutModel {
  readonly pageTitle: string;
  readonly pageIntro: string;
  readonly policies: readonly CancellationPolicyRow[];
  readonly pagination: PaginationViewModel;
  readonly feedback?: FeedbackViewModel;
}

export interface CancellationPolicyFormPageModel
  extends CancellationPolicyLayoutModel {
  readonly pageTitle: string;
  readonly formAction: string;
  readonly submitLabel: string;
  readonly policy?: CancellationPolicyView;
  readonly lateChargeTypeOptions: readonly {
    readonly value: string;
    readonly label: string;
    readonly selected: boolean;
  }[];
  readonly form: {
    readonly name: string;
    readonly cutoffDays: string;
    readonly lateChargeType: string;
    readonly lateChargeValue: string;
  };
}

const LATE_CHARGE_TYPE_LABELS = Object.freeze({
  none: "No late charge",
  fixed: "Fixed amount",
  percent: "Percentage",
});

function isCancellationPolicyNotice(
  value: unknown,
): value is CancellationPolicyNotice {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(
      CANCELLATION_POLICY_NOTICES,
      value,
    )
  );
}

function lateChargeDisplay(policy: CancellationPolicyView): string {
  if (policy.lateChargeType === "none") {
    return "No late charge";
  }

  if (policy.lateChargeType === "fixed") {
    return formatInrAmount(policy.lateChargeValue);
  }

  return `${policy.lateChargeValue}%`;
}

function toPolicyRow(
  policy: CancellationPolicyView,
): CancellationPolicyRow {
  return Object.freeze({
    id: policy.id,
    name: policy.name,
    cutoffDays: policy.cutoffDays,
    lateChargeType: policy.lateChargeType,
    lateChargeDisplay: lateChargeDisplay(policy),
    isDefault: policy.isDefault,
    isActive: policy.isActive,
  });
}

/**
 * Administrator-only cancellation-policy pages and form endpoints.
 *
 * Handlers parse strict allowlisted DTOs, resolve the session actor, and
 * delegate writes to CancellationPolicyService. Default selection is a
 * separate CSRF-protected route so it is never an accidental side effect of
 * editing policy text.
 */
@Controller(CANCELLATION_POLICY_ROUTE)
export class CancellationPoliciesController {
  constructor(
    private readonly policies: CancellationPolicyService,
    private readonly csrf: CsrfService,
  ) {}

  @Get()
  @Roles(StaffRole.Admin)
  @Render(CANCELLATION_POLICY_VIEWS.list)
  async list(
    @Req() request: Request,
    @Query() query: Readonly<Record<string, unknown>>,
  ): Promise<CancellationPolicyListPageModel> {
    const policies = (await this.policies.list()).map(toPolicyRow);
    const paginated = paginate(policies, parsePagination(query), {
      basePath: CANCELLATION_POLICY_BASE_PATH,
      label: "Cancellation policies",
    });
    const notice = query.notice;
    const model: CancellationPolicyListPageModel = {
      ...this.layoutModel(request, CANCELLATION_POLICY_BASE_PATH),
      pageTitle: "Cancellation policies",
      pageIntro:
        "Set the whole-day cutoff and late charge used when a booking is cancelled after that cutoff.",
      policies: paginated.items,
      pagination: paginated.pagination,
    };

    if (isCancellationPolicyNotice(notice)) {
      return {
        ...model,
        feedback: {
          kind: "success",
          text: CANCELLATION_POLICY_NOTICES[notice],
        },
      };
    }

    return model;
  }

  @Get("/new")
  @Roles(StaffRole.Admin)
  @Render(CANCELLATION_POLICY_VIEWS.form)
  newPolicy(
    @Req() request: Request,
  ): CancellationPolicyFormPageModel {
    return {
      ...this.layoutModel(
        request,
        `${CANCELLATION_POLICY_BASE_PATH}/new`,
      ),
      pageTitle: "Add cancellation policy",
      formAction: CANCELLATION_POLICY_BASE_PATH,
      submitLabel: "Add policy",
      lateChargeTypeOptions: this.typeOptions("percent"),
      form: {
        name: "",
        cutoffDays: "1",
        lateChargeType: "percent",
        lateChargeValue: "100.00",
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
    const dto = parseCreateCancellationPolicyDto(body);

    await this.policies.create(
      {
        name: dto.name,
        cutoffDays: dto.cutoffDays,
        lateChargeType: dto.lateChargeType,
        lateChargeValue: dto.lateChargeValue,
        isDefault: dto.isDefault,
      },
      this.actorContext(request),
    );

    this.redirect(response, "policy-created");
  }

  @Get("/:id/edit")
  @Roles(StaffRole.Admin)
  @Render(CANCELLATION_POLICY_VIEWS.form)
  async edit(
    @Param("id") rawId: string,
    @Req() request: Request,
  ): Promise<CancellationPolicyFormPageModel> {
    const policyId = parseCancellationPolicyId(rawId);
    const policy = await this.policies.get(policyId);

    return {
      ...this.layoutModel(
        request,
        `${CANCELLATION_POLICY_BASE_PATH}/${policy.id}/edit`,
      ),
      pageTitle: "Edit cancellation policy",
      formAction: `${CANCELLATION_POLICY_BASE_PATH}/${policy.id}`,
      submitLabel: "Save changes",
      policy,
      lateChargeTypeOptions: this.typeOptions(policy.lateChargeType),
      form: {
        name: policy.name,
        cutoffDays: String(policy.cutoffDays),
        lateChargeType: policy.lateChargeType,
        lateChargeValue: policy.lateChargeValue,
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
    const policyId = parseCancellationPolicyId(rawId);
    const dto = parseUpdateCancellationPolicyDto(body);

    await this.policies.update(
      policyId,
      {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.cutoffDays !== undefined
          ? { cutoffDays: dto.cutoffDays }
          : {}),
        ...(dto.lateChargeType !== undefined
          ? { lateChargeType: dto.lateChargeType }
          : {}),
        ...(dto.lateChargeValue !== undefined
          ? { lateChargeValue: dto.lateChargeValue }
          : {}),
      },
      this.actorContext(request),
    );

    this.redirect(response, "policy-updated");
  }

  @Post("/:id/status")
  @Roles(StaffRole.Admin)
  @CsrfProtected()
  async changeStatus(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const policyId = parseCancellationPolicyId(rawId);
    const dto = parseCancellationPolicyStatusDto(body);
    const policy = await this.policies.setStatus(
      policyId,
      dto.status,
      this.actorContext(request),
    );

    this.redirect(
      response,
      policy.isActive ? "policy-reactivated" : "policy-deactivated",
    );
  }

  @Post("/:id/default")
  @Roles(StaffRole.Admin)
  @CsrfProtected()
  async makeDefault(
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const policyId = parseCancellationPolicyId(rawId);
    parseCancellationPolicyDefaultDto(body);

    await this.policies.setDefault(
      policyId,
      this.actorContext(request),
    );

    this.redirect(response, "policy-default-changed");
  }

  private typeOptions(
    selected: string,
  ): CancellationPolicyFormPageModel["lateChargeTypeOptions"] {
    return (Object.keys(LATE_CHARGE_TYPE_LABELS) as Array<
      keyof typeof LATE_CHARGE_TYPE_LABELS
    >).map((value) => ({
      value,
      label: LATE_CHARGE_TYPE_LABELS[value],
      selected: value === selected,
    }));
  }

  private actorContext(request: Request): CancellationPolicyActorContext {
    const session = getRequestSession(request);

    return {
      actorStaffAccountId: session?.staffAccountId ?? null,
      actorLoginIdentifier: null,
      sourceIp:
        request.ip ?? request.socket?.remoteAddress ?? "unknown",
      requestId: getRequestId(request),
    };
  }

  private layoutModel(
    request: Request,
    currentPath: string,
  ): CancellationPolicyLayoutModel {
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
    notice: CancellationPolicyNotice,
  ): void {
    response.redirect(
      303,
      `${CANCELLATION_POLICY_BASE_PATH}?notice=${encodeURIComponent(notice)}`,
    );
  }
}

export {
  CancellationPoliciesController as CancellationPolicyController,
};