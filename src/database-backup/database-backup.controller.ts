import {
  BadRequestException,
  ConflictException,
  Controller,
  Get,
  Post,
  Render,
  Req,
  Res,
  ServiceUnavailableException,
  Body,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { AuditOutcome } from "../audit/audit-event.entity";
import { AuditAction, AuditService } from "../audit/audit.service";
import { CsrfProtected } from "../auth/csrf.guard";
import { CsrfService } from "../auth/csrf.service";
import { navigationForSession } from "../auth/navigation-policy";
import { Roles } from "../auth/permissions";
import { getRequestSession } from "../auth/session.middleware";
import { DEFAULT_PRODUCT_NAME } from "../common/views/handlebars-view";
import { StaffRole } from "../staff/staff-account.entity";
import { DatabaseBackupArtifact, DatabaseBackupService } from "./database-backup.service";

@Controller("settings/database-backup")
export class DatabaseBackupController {
  constructor(
    private readonly backups: DatabaseBackupService,
    private readonly csrf: CsrfService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @Roles(StaffRole.Admin)
  @Render("settings/database-backup")
  page(@Req() request: Request) {
    const session = getRequestSession(request)!;
    return {
      productName: DEFAULT_PRODUCT_NAME,
      pageTitle: "Database backup",
      displayName: session.account?.displayName ?? "",
      role: session.account?.role ?? StaffRole.Admin,
      navigation: navigationForSession(session, "/settings/database-backup"),
      csrfToken: this.csrf.createToken(session),
    };
  }

  @Post("download")
  @Roles(StaffRole.Admin)
  @CsrfProtected()
  async download(
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const record = typeof body === "object" && body !== null
      ? body as Record<string, unknown>
      : {};
    if (Object.keys(record).some((key) => key !== "_csrf")) {
      throw new BadRequestException("The backup request is invalid.");
    }
    if (this.backups.isBusy()) {
      throw new ConflictException("Another database backup is already being prepared.");
    }

    const session = getRequestSession(request)!;
    const sourceIp = request.ip ?? request.socket.remoteAddress ?? "unknown";
    let artifact: DatabaseBackupArtifact | undefined;
    try {
      artifact = await this.backups.create();
      await this.audit.record({
        action: AuditAction.DatabaseBackupGenerated,
        outcome: AuditOutcome.Success,
        sourceIp,
        actorStaffAccountId: session.staffAccountId,
        occurredAt: new Date(),
      });
    } catch {
      if (artifact) await artifact.dispose();
      try {
        await this.audit.record({
          action: AuditAction.DatabaseBackupGenerated,
          outcome: AuditOutcome.Failure,
          sourceIp,
          actorStaffAccountId: session.staffAccountId,
          occurredAt: new Date(),
        });
      } catch {
        // The response remains a fixed safe failure even if auditing is unavailable.
      }
      throw new ServiceUnavailableException(
        "The database backup could not be created. Check the backup configuration and try again.",
      );
    }

    try {
      response.status(200);
      response.setHeader("Content-Type", "application/gzip");
      response.setHeader("Content-Disposition", `attachment; filename="${artifact.filename}"`);
      response.setHeader("Content-Length", String(artifact.bytes));
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("Pragma", "no-cache");
      response.setHeader("X-Content-Type-Options", "nosniff");
      await pipeline(createReadStream(artifact.path), response);
    } catch {
      response.destroy();
    } finally {
      await artifact.dispose();
    }
  }
}
