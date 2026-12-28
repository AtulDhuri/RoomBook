import { DynamicModule, Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { AuditEvent } from "../audit/audit-event.entity";
import { AuditService } from "../audit/audit.service";
import { ValidatedEnvironment } from "../config/app-config";
import { AppConfigModule } from "../config/config.module";
import { StaffAccount } from "../staff/staff-account.entity";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { CsrfService } from "./csrf.service";
import { LoginAttemptRecord } from "./login-attempt-record.entity";
import { LoginRateLimitBucket } from "./login-rate-limit-bucket.entity";
import { LoginRateLimitService } from "./login-rate-limit.service";
import { PasswordService } from "./password.service";
import { SessionRecord } from "./session-record.entity";
import { SessionService } from "./session.service";

/**
 * Authentication HTTP slice: login, logout, own-password change, and the
 * services those routes coordinate.
 *
 * The validated environment is supplied through AppConfigModule so the
 * controller receives the cookie policy and SessionService receives the
 * derived token-lookup key. Repository access is limited to the entities the
 * authentication boundary actually uses.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      StaffAccount,
      SessionRecord,
      LoginAttemptRecord,
      LoginRateLimitBucket,
      AuditEvent,
    ]),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    PasswordService,
    SessionService,
    LoginRateLimitService,
    CsrfService,
    AuditService,
  ],
  exports: [AuthService],
})
export class AuthModule {
  static register(validated: ValidatedEnvironment): DynamicModule {
    return {
      module: AuthModule,
      imports: [AppConfigModule.register(validated)],
    };
  }
}