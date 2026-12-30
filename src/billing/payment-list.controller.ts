import { Controller, Get, Query, Render, Req } from "@nestjs/common";
import type { Request } from "express";
import { CsrfService } from "../auth/csrf.service";
import { Roles } from "../auth/permissions";
import { getRequestSession } from "../auth/session.middleware";
import { StaffRole } from "../staff/staff-account.entity";
import { billingLayout } from "./billing-layout";
import { PaymentListViewService } from "./payment-list-view.service";

@Controller()
export class PaymentListController {
  constructor(
    private readonly paymentListViews: PaymentListViewService,
    private readonly csrf: CsrfService,
  ) {}

  @Get("payments")
  @Roles(StaffRole.Admin, StaffRole.Staff)
  @Render("payments/list")
  async paymentList(@Req() request: Request, @Query() query: Readonly<Record<string, unknown>>) {
    const session = getRequestSession(request);
    return {
      ...billingLayout(session, "/payments", session ? this.csrf.createToken(session) : ""),
      ...(await this.paymentListViews.build(query)),
    };
  }
}
