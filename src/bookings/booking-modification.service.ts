import { Injectable } from "@nestjs/common";

import type { BookingActorContext } from "./booking.service";
import { DateRoomChangeService } from "./date-room-change.service";
import { EarlyCheckOutService } from "./early-check-out.service";
import { StayExtensionService } from "./stay-extension.service";
import type {
  BookingExtensionOutcome,
  BookingExtensionReview,
  BookingModificationOutcome,
  BookingModificationReview,
  EarlyCheckOutCommand,
  EarlyCheckOutOutcome,
  EarlyCheckOutReview,
  ExtendBookingCommand,
  ModifyBookingCommand,
} from "./booking-modification.models";

export * from "./booking-modification.errors";
export * from "./booking-modification.models";

@Injectable()
export class BookingModificationService {
  constructor(
    private readonly dateRoomChanges: DateRoomChangeService,
    private readonly stayExtensions: StayExtensionService,
    private readonly earlyCheckOuts: EarlyCheckOutService,
  ) {}

  reviewModification(bookingId: string, command: ModifyBookingCommand): Promise<BookingModificationReview> {
    return this.dateRoomChanges.reviewModification(bookingId, command);
  }

  commitModification(
    bookingId: string,
    command: ModifyBookingCommand,
    actorContext: BookingActorContext,
  ): Promise<BookingModificationOutcome> {
    return this.dateRoomChanges.commitModification(bookingId, command, actorContext);
  }

  reviewExtension(bookingId: string, command: ExtendBookingCommand): Promise<BookingExtensionReview> {
    return this.stayExtensions.reviewExtension(bookingId, command);
  }

  commitExtension(
    bookingId: string,
    command: ExtendBookingCommand,
    actorContext: BookingActorContext,
  ): Promise<BookingExtensionOutcome> {
    return this.stayExtensions.commitExtension(bookingId, command, actorContext);
  }

  reviewEarlyCheckOut(bookingId: string): Promise<EarlyCheckOutReview> {
    return this.earlyCheckOuts.reviewEarlyCheckOut(bookingId);
  }

  commitEarlyCheckOut(
    bookingId: string,
    command: EarlyCheckOutCommand,
    actorContext: BookingActorContext,
  ): Promise<EarlyCheckOutOutcome> {
    return this.earlyCheckOuts.commitEarlyCheckOut(bookingId, command, actorContext);
  }
}

export { BookingModificationService as BookingModificationsService };
