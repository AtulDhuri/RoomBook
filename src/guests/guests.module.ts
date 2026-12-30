import { DynamicModule, Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { AuditEvent } from "../audit/audit-event.entity";
import { AuditService } from "../audit/audit.service";
import { CsrfService } from "../auth/csrf.service";
import { Booking } from "../bookings/booking.entity";
import { ValidatedEnvironment } from "../config/app-config";
import { Payment } from "../payments/payment.entity";
import { PropertySettings } from "../property/property-settings.entity";
import { PropertySettingsService } from "../property/property-settings.service";
import { SERVER_CLOCK, SYSTEM_SERVER_CLOCK } from "../property/server-clock";
import { AppConfigModule } from "../config/config.module";
import { Guest } from "./guest.entity";
import { GuestPreference } from "./guest-preference.entity";
import { GuestPreferenceService } from "./guest-preference.service";
import { GuestService } from "./guest.service";
import { GuestSummaryService } from "./guest-summary.service";
import { GuestsController } from "./guests.controller";

/**
 * Guest Management HTTP slice for both staff roles.
 *
 * The module owns the Guest repository. AuditService receives the existing
 * AuditEvent repository so Guest mutations share one transaction through the
 * transactional EntityManager.
 */
@Module({
  imports: [TypeOrmModule.forFeature([Guest, GuestPreference, Booking, Payment, PropertySettings, AuditEvent])],
  controllers: [GuestsController],
  providers: [
    GuestService,
    GuestPreferenceService,
    GuestSummaryService,
    PropertySettingsService,
    { provide: SERVER_CLOCK, useValue: SYSTEM_SERVER_CLOCK },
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
