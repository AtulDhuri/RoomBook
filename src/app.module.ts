import { DynamicModule, Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";

import { AuditModule } from "./audit/audit.module";
import { AuthenticationGuard } from "./auth/authentication.guard";
import { AuthModule } from "./auth/auth.module";
import { BillingModule } from "./billing/billing.module";
import { RolesGuard } from "./auth/roles.guard";
import { BookingsModule } from "./bookings/bookings.module";
import { FoodNotesModule } from "./bookings/food-notes.module";
import { CommonHttpModule } from "./common/common-http.module";
import { ValidatedEnvironment } from "./config/app-config";
import { AppConfigModule } from "./config/config.module";
import { CancellationPoliciesModule } from "./cancellation-policies/cancellation-policies.module";
import { DatabaseModule } from "./database/database.module";
import { DatabaseBackupModule } from "./database-backup/database-backup.module";
import { GuestsModule } from "./guests/guests.module";
import { HomeModule } from "./home/home.module";
import { PropertyModule } from "./property/property.module";
import { PaymentsModule } from "./payments/payments.module";
import { RoomsModule } from "./rooms/rooms.module";
import { StaffModule } from "./staff/staff.module";
import { TrialAccessGuard } from "./trial/trial-access.middleware";

/**
 * Root HTTP application module.
 *
 * Startup-validated configuration is registered explicitly by the HTTP
 * entrypoint after environment validation succeeds. The database module
 * verifies MySQL connectivity while the application is being created, before
 * the HTTP listener opens; HTTP startup never runs migrations or the one-time
 * Administrator bootstrap.
 *
 * Authentication and role guards are global so every controller route must
 * carry explicit permission metadata. Public routes opt in with @Public();
 * missing metadata is denied. The method-agnostic Administrator_Path
 * middleware is registered separately on the HTTP adapter in main.ts because
 * global guards do not run for unmatched methods or paths.
 */
@Module({
  imports: [CommonHttpModule],
  controllers: [],
  providers: [
    {
      provide: APP_GUARD,
      useClass: TrialAccessGuard,
    },
    {
      provide: APP_GUARD,
      useClass: AuthenticationGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],
})
export class AppModule {
  static register(validated: ValidatedEnvironment): DynamicModule {
    return {
      module: AppModule,
      imports: [
        CommonHttpModule,
        AppConfigModule.register(validated),
        DatabaseModule.register(validated),
        DatabaseBackupModule.register(validated),
        AuthModule.register(validated),
        StaffModule.register(validated),
        RoomsModule.register(validated),
        CancellationPoliciesModule.register(validated),
        GuestsModule.register(validated),
        PropertyModule,
        AuditModule,
        BookingsModule,
        PaymentsModule,
        FoodNotesModule,
        HomeModule,
        BillingModule,
      ],
    };
  }
}
