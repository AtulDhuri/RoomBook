import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { AuditEvent } from "../audit/audit-event.entity";
import { AuditService } from "../audit/audit.service";
import { CsrfService } from "../auth/csrf.service";
import { BookingNightlyRate } from "../bookings/booking-nightly-rate.entity";
import { Booking } from "../bookings/booking.entity";
import { Payment } from "../payments/payment.entity";
import { PropertySettings } from "../property/property-settings.entity";
import { PropertySettingsService } from "../property/property-settings.service";
import { SERVER_CLOCK, SYSTEM_SERVER_CLOCK } from "../property/server-clock";
import { BillingController } from "./billing.controller";

/** Hotel details and printable bills. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Booking,
      BookingNightlyRate,
      Payment,
      PropertySettings,
      AuditEvent,
    ]),
  ],
  controllers: [BillingController],
  providers: [
    PropertySettingsService,
    AuditService,
    CsrfService,
    { provide: SERVER_CLOCK, useValue: SYSTEM_SERVER_CLOCK },
  ],
})
export class BillingModule {}
