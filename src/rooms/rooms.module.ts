import { DynamicModule, Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { AuditEvent } from "../audit/audit-event.entity";
import { AuditService } from "../audit/audit.service";
import { CsrfService } from "../auth/csrf.service";
import { ValidatedEnvironment } from "../config/app-config";
import { AppConfigModule } from "../config/config.module";
import { DashboardModule } from "../dashboard/dashboard.module";
import { RoomPriceOverride } from "./room-price-override.entity";
import { RoomPriceOverrideService } from "./room-price-override.service";
import { Room } from "./room.entity";
import { RoomService } from "./room.service";
import { RoomsController } from "./rooms.controller";
import { PricingService } from "./pricing.service";

/**
 * Administrator Room Management HTTP slice.
 *
 * The module owns the Room and Room price-override repositories.
 * AuditService is supplied the existing AuditEvent repository so Room and
 * price-override mutations share one transaction through the transactional
 * EntityManager.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([Room, RoomPriceOverride, AuditEvent]),
    DashboardModule,
  ],
  controllers: [RoomsController],
  providers: [
    RoomService,
    RoomPriceOverrideService,
    PricingService,
    AuditService,
    CsrfService,
  ],
  exports: [RoomService, RoomPriceOverrideService, PricingService],
})
export class RoomsModule {
  static register(validated: ValidatedEnvironment): DynamicModule {
    return {
      module: RoomsModule,
      imports: [AppConfigModule.register(validated)],
    };
  }
}