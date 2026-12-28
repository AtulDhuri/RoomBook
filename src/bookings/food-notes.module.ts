import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { AuditEvent } from "../audit/audit-event.entity";
import { AuditService } from "../audit/audit.service";
import { SERVER_CLOCK, SYSTEM_SERVER_CLOCK } from "../property/server-clock";
import { BookingFoodNote } from "./booking-food-note.entity";
import { Booking } from "./booking.entity";
import { BookingsModule } from "./bookings.module";
import { FoodNoteService } from "./food-note.service";
import { FoodNotesController } from "./food-notes.controller";

/**
 * Advance Food_Order_Notes for Bookings.
 *
 * Owns the note repository, the note service, and the both-role routes under
 * `/bookings/:id/food-notes`. It exposes no menu, ordering, price, charge,
 * invoice, or Payment behavior. BookingsModule supplies Booking reads and
 * the session-bound CSRF service.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([BookingFoodNote, Booking, AuditEvent]),
    BookingsModule,
  ],
  controllers: [FoodNotesController],
  providers: [
    FoodNoteService,
    AuditService,
    {
      provide: SERVER_CLOCK,
      useValue: SYSTEM_SERVER_CLOCK,
    },
  ],
  exports: [FoodNoteService],
})
export class FoodNotesModule {}

export { FoodNotesModule as FoodNoteModule };
