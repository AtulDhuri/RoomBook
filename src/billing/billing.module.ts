import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { AuditEvent } from "../audit/audit-event.entity";
import { AuditService } from "../audit/audit.service";
import { CsrfService } from "../auth/csrf.service";
import { BookingNightlyRate } from "../bookings/booking-nightly-rate.entity";
import { Booking } from "../bookings/booking.entity";
import { Payment } from "../payments/payment.entity";
import { PaymentService } from "../payments/payment.service";
import { PropertySettings } from "../property/property-settings.entity";
import { PropertySettingsService } from "../property/property-settings.service";
import { SERVER_CLOCK, SYSTEM_SERVER_CLOCK } from "../property/server-clock";
import { BillController } from "./bill.controller";
import { BillViewService } from "./bill-view.service";
import { CaReportController } from "./ca-report.controller";
import { CaReportService } from "./ca-report.service";
import { HotelSettingsController } from "./hotel-settings.controller";
import { HotelSettingsService } from "./hotel-settings.service";
import { InvoiceBooking } from "./invoice-booking.entity";
import { InvoiceFyCounter } from "./invoice-counter.entity";
import { InvoiceController } from "./invoice.controller";
import { IssuedInvoice } from "./invoice.entity";
import { InvoiceService } from "./invoice.service";
import { PaymentListController } from "./payment-list.controller";
import { PaymentListViewService } from "./payment-list-view.service";

/** Hotel details, immutable invoices, and CA reports. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Booking,
      BookingNightlyRate,
      Payment,
      PropertySettings,
      AuditEvent,
      IssuedInvoice,
      InvoiceBooking,
      InvoiceFyCounter,
    ]),
  ],
  controllers: [HotelSettingsController, PaymentListController, BillController, InvoiceController, CaReportController],
  providers: [
    PropertySettingsService,
    HotelSettingsService,
    AuditService,
    CsrfService,
    PaymentService,
    InvoiceService,
    BillViewService,
    PaymentListViewService,
    CaReportService,
    { provide: SERVER_CLOCK, useValue: SYSTEM_SERVER_CLOCK },
  ],
})
export class BillingModule {}
