import { DynamicModule, Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { AuditEvent } from "../audit/audit-event.entity";
import { AuditService } from "../audit/audit.service";
import { CsrfService } from "../auth/csrf.service";
import { ValidatedEnvironment } from "../config/app-config";
import { AppConfigModule } from "../config/config.module";
import { Guest } from "./guest.entity";
import { GuestPreference } from "./guest-preference.entity";
import { GuestPreferenceService } from "./guest-preference.service";
import { GuestService } from "./guest.service";
import { GuestsController } from "./guests.controller";

/**
 * Guest Management HTTP slice for both staff roles.
 *
 * The module owns the Guest repository. AuditService receives the existing
 * AuditEvent repository so Guest mutations share one transaction through the
 * transactional EntityManager.
 */
@Module({
  imports: [TypeOrmModule.forFeature([Guest, GuestPreference, AuditEvent])],
  controllers: [GuestsController],
  providers: [
    GuestService,
    GuestPreferenceService,
    AuditService,
    CsrfService,
  ],
  exports: [GuestService, GuestPreferenceService],
})
export class GuestsModule {
  static register(validated: ValidatedEnvironment): DynamicModule {
    return {
      module: GuestsModule,
      imports: [AppConfigModule.register(validated)],
    };
  }
}

export { GuestsModule as GuestModule };