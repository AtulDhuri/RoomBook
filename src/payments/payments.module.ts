import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { AuditEvent } from "../audit/audit-event.entity";
import { AuditService } from "../audit/audit.service";
import { Booking } from "../bookings/booking.entity";
import { BookingsModule } from "../bookings/bookings.module";
import { SERVER_CLOCK, SYSTEM_SERVER_CLOCK } from "../property/server-clock";
import { Payment } from "./payment.entity";
import { PaymentsController } from "./payments.controller";
import { PaymentService } from "./payment.service";

/**
 * Offline manual Payment register.
 *
 * The module owns the append-only Payment repository, the balance projection
 * service, and the both-role "Record payment" form and POST routes. It
 * exposes no gateway client, payment initiation, processing, verification,
 * collection, update, delete, hosted checkout, payment link, webhook, online
 * status, or refund behavior. BookingsModule supplies Booking reads and the
 * session-bound CSRF service.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([Payment, Booking, AuditEvent]),
    BookingsModule,
  ],
  controllers: [PaymentsController],
  providers: [
    PaymentService,
    AuditService,
    {
      provide: SERVER_CLOCK,
      useValue: SYSTEM_SERVER_CLOCK,
    },
  ],
  exports: [PaymentService],
})
export class PaymentsModule {}

export { PaymentsModule as PaymentModule };
