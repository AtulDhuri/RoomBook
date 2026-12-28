import { DynamicModule, Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { AuditEvent } from "../audit/audit-event.entity";
import { AuditService } from "../audit/audit.service";
import { CsrfService } from "../auth/csrf.service";
import { PasswordService } from "../auth/password.service";
import { SessionRecord } from "../auth/session-record.entity";
import { SessionService } from "../auth/session.service";
import { ValidatedEnvironment } from "../config/app-config";
import { AppConfigModule } from "../config/config.module";
import { StaffAccount } from "./staff-account.entity";
import { StaffController } from "./staff.controller";
import { StaffAccountService } from "./staff.service";

/**
 * Staff-account HTTP slice.
 *
 * Route integration is intentionally separate from this module definition:
 * callers must import `StaffModule.register(validated)` so SessionService
 * receives the startup-validated configuration and token-lookup key. The
 * static feature metadata keeps repositories/controllers/providers together
 * for focused module tests that override those providers explicitly.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([StaffAccount, SessionRecord, AuditEvent]),
  ],
  controllers: [StaffController],
  providers: [
    StaffAccountService,
    PasswordService,
    SessionService,
    AuditService,
    CsrfService,
  ],
  exports: [StaffAccountService],
})
export class StaffModule {
  static register(validated: ValidatedEnvironment): DynamicModule {
    return {
      module: StaffModule,
      imports: [AppConfigModule.register(validated)],
    };
  }
}