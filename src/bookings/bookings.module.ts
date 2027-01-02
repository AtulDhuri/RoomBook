import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { AuditEvent } from "../audit/audit-event.entity";
import { AuditService } from "../audit/audit.service";
import { InvoiceService } from "../billing/invoice.service";
import { PastBookingController } from "../past-bookings/past-booking.controller";
import { PastBookingService } from "../past-bookings/past-booking.service";
import { CsrfService } from "../auth/csrf.service";
import { CancellationPolicy } from "../cancellation-policies/cancellation-policy.entity";
import { Guest } from "../guests/guest.entity";
import { GuestService } from "../guests/guest.service";
import { PropertySettings } from "../property/property-settings.entity";
import { PropertySettingsService } from "../property/property-settings.service";
import { SERVER_CLOCK, SYSTEM_SERVER_CLOCK } from "../property/server-clock";
import { Payment } from "../payments/payment.entity";
import { PaymentService } from "../payments/payment.service";
import { PricingService } from "../rooms/pricing.service";
import { Room } from "../rooms/room.entity";
import { AvailabilityService } from "./availability.service";
import { BookingFoodNote } from "./booking-food-note.entity";
import { BookingNightlyRate } from "./booking-nightly-rate.entity";
import { FoodNoteService } from "./food-note.service";
import { BookingListViewService } from "./booking-list-view.service";
import { BookingModificationService } from "./booking-modification.service";
import { DateRoomChangeService } from "./date-room-change.service";
import { EarlyCheckOutService } from "./early-check-out.service";
import { StayExtensionService } from "./stay-extension.service";
import { CancellationService } from "./cancellation.service";
import { BookingQueryService } from "./booking-query.service";
import { BookingReferenceService } from "./booking-reference.service";
import { BookingService } from "./booking.service";
import { Booking } from "./booking.entity";
import { InventoryLockService } from "./inventory-lock.service";
import {
  BookingCancellationController,
  BookingCreationController,
  BookingDetailController,
  BookingModificationController,
  BookingPriceController,
  BookingStayController,
  BookingsController,
} from "./bookings.controller";
import { RoomOptionsService } from "./room-options.service";
import { PriceAdjustmentService } from "./price-adjustment.service";
import { StayPricingService } from "./stay-pricing.service";
import { StayService } from "./stay.service";

/**
 * Availability, advance/walk-in Booking creation, and both-role Booking HTTP
 * routes.
 *
 * The module owns the Booking and related repositories, supplies the
 * lock/reference/availability/query services used by reads and writes, and
 * writes Audit_Events through the same transaction as each Booking mutation.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Booking,
      BookingNightlyRate,
      Room,
      Guest,
      CancellationPolicy,
      PropertySettings,
      AuditEvent,
      Payment,
      BookingFoodNote,
    ]),
  ],
  controllers: [
    BookingsController,
    BookingCreationController,
    BookingDetailController,
    BookingPriceController,
    BookingStayController,
    BookingCancellationController,
    BookingModificationController,
    PastBookingController,
  ],
  providers: [
    BookingService,
    PastBookingService,
    InvoiceService,
    StayPricingService,
    RoomOptionsService,
    PriceAdjustmentService,
    BookingQueryService,
    BookingListViewService,
    GuestService,
    BookingReferenceService,
    InventoryLockService,
    AvailabilityService,
    StayService,
    CancellationService,
    DateRoomChangeService,
    StayExtensionService,
    EarlyCheckOutService,
    BookingModificationService,
    PropertySettingsService,
    PricingService,
    AuditService,
    CsrfService,
    PaymentService,
    FoodNoteService,
    {
      provide: SERVER_CLOCK,
      useValue: SYSTEM_SERVER_CLOCK,
    },
  ],
  exports: [
    BookingService,
    BookingQueryService,
    BookingReferenceService,
    InventoryLockService,
    AvailabilityService,
    StayService,
    CancellationService,
    BookingModificationService,
    PropertySettingsService,
    PricingService,
    AuditService,
    CsrfService,
  ],
})
export class BookingsModule {}

export { BookingsModule as BookingModule };
