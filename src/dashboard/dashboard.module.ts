import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { AuditEvent } from "../audit/audit-event.entity";
import { AuditService } from "../audit/audit.service";
import { Booking } from "../bookings/booking.entity";
import { Payment } from "../payments/payment.entity";
import { PaymentService } from "../payments/payment.service";
import { PropertySettings } from "../property/property-settings.entity";
import { PropertySettingsService } from "../property/property-settings.service";
import { SERVER_CLOCK, SYSTEM_SERVER_CLOCK } from "../property/server-clock";
import { Room } from "../rooms/room.entity";
import { DashboardService } from "./dashboard.service";

/** Read-only dashboard data. It registers no route of its own. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Booking,
      Room,
      Payment,
      PropertySettings,
      AuditEvent,
    ]),
  ],
  providers: [
    DashboardService,
    PaymentService,
    PropertySettingsService,
    AuditService,
    { provide: SERVER_CLOCK, useValue: SYSTEM_SERVER_CLOCK },
  ],
  exports: [DashboardService],
})
export class DashboardModule {}
