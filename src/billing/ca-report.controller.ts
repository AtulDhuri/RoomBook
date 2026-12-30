import { Controller, Get, Query, Render, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { AuditOutcome } from "../audit/audit-event.entity";
import { AuditAction, AuditService } from "../audit/audit.service";
import { CsrfService } from "../auth/csrf.service";
import { navigationForSession } from "../auth/navigation-policy";
import { Roles } from "../auth/permissions";
import { getRequestSession } from "../auth/session.middleware";
import {
  paginate,
  parsePagination,
  withoutPagination,
} from "../common/pagination";
import { DEFAULT_PRODUCT_NAME } from "../common/views/handlebars-view";
import { PropertySettingsService } from "../property/property-settings.service";
import { StaffRole } from "../staff/staff-account.entity";
import { parseCaReportPeriod } from "./ca-report";
import { CaReportService } from "./ca-report.service";

@Controller("reports/ca")
export class CaReportController {
  constructor(
    private readonly reports: CaReportService,
    private readonly settings: PropertySettingsService,
    private readonly csrf: CsrfService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @Roles(StaffRole.Admin)
  @Render("reports/ca")
  async page(
    @Req() request: Request,
    @Query() query: Record<string, unknown>,
  ) {
    const paginationRequest = parsePagination(query);
    const reportQuery = withoutPagination(query, "page");
    const period = parseCaReportPeriod(
      reportQuery,
      await this.settings.getBusinessDate(),
    );
    const report = await this.reports.build(period);
    const invoicePage = paginate(report.invoices, paginationRequest, {
      basePath: "/reports/ca",
      query: reportQuery,
      label: "Issued invoices pagination",
    });
    const session = getRequestSession(request)!;

    await this.audit.record({
      action: AuditAction.CaReportGenerated,
      outcome: AuditOutcome.Success,
      sourceIp:
        request.ip ?? request.socket.remoteAddress ?? "unknown",
      actorStaffAccountId: session.staffAccountId,
      metadata: {
        reportFrom: period.from,
        reportTo: period.toInclusive,
        reportFormat: "screen",
      },
    });

    return {
      productName: DEFAULT_PRODUCT_NAME,
      pageTitle: "CA Reports",
      displayName: session.account?.displayName ?? "",
      role: session.account?.role ?? StaffRole.Admin,
      navigation: navigationForSession(session, "/reports/ca"),
      csrfToken: this.csrf.createToken(session),
      report,
      period,
      filters: {
        from: typeof reportQuery.from === "string" ? reportQuery.from : "",
        to: typeof reportQuery.to === "string" ? reportQuery.to : "",
        month: typeof reportQuery.month === "string" ? reportQuery.month : "",
        fy: typeof reportQuery.fy === "string" ? reportQuery.fy : "",
      },
      invoices: invoicePage.items,
      pagination: invoicePage.pagination,
      downloadQuery: `from=${encodeURIComponent(period.from)}&to=${encodeURIComponent(period.toInclusive)}`,
    };
  }

  @Get("download")
  @Roles(StaffRole.Admin)
  async download(
    @Req() request: Request,
    @Res() response: Response,
    @Query() query: Record<string, unknown>,
  ): Promise<void> {
    const period = parseCaReportPeriod(
      query,
      await this.settings.getBusinessDate(),
    );
    const session = getRequestSession(request)!;
    const buffer = await this.reports.workbook(period, {
      staffAccountId: session.staffAccountId!,
      sourceIp:
        request.ip ?? request.socket.remoteAddress ?? "unknown",
    });

    response.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    response.setHeader(
      "Content-Disposition",
      `attachment; filename="ca-report-${period.from}-to-${period.toInclusive}.xlsx"`,
    );
    response.setHeader("Cache-Control", "no-store");
    response.status(200).send(buffer);
  }
}
