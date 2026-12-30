import type { AuditChangedField } from "../audit/audit.service";
import type { Booking, BookingStatus } from "./booking.entity";

export interface ModifyBookingCommand {
  readonly arrivalDate?: string;
  readonly departureDate?: string;
  readonly roomId?: string;
  readonly confirmTotalChange?: boolean;
}

export interface ModificationNight {
  readonly stayDate: string;
  readonly nightlyRate: string;
}

export interface BookingModificationReview {
  readonly bookingId: string;
  readonly bookingReference: string;
  readonly status: BookingStatus;
  readonly currencyCode: string;
  readonly businessDate: string;
  readonly previousArrivalDate: string;
  readonly newArrivalDate: string;
  readonly previousDepartureDate: string;
  readonly newDepartureDate: string;
  readonly previousRoomId: string;
  readonly previousRoomNumber: string;
  readonly newRoomId: string;
  readonly newRoomNumber: string;
  readonly changedFields: readonly AuditChangedField[];
  readonly previousNights: readonly ModificationNight[];
  readonly newNights: readonly ModificationNight[];
  readonly previousTotal: string;
  readonly newTotal: string;
  readonly totalChanged: boolean;
  readonly confirmationRequired: boolean;
  readonly paymentTotal: string;
  readonly outstandingBalance: string;
  readonly overpaymentAmount: string;
}

export interface BookingModificationOutcome {
  readonly booking: Booking;
  readonly review: BookingModificationReview;
}

export interface ExtendBookingCommand {
  readonly departureDate: string;
  readonly confirmTotalChange?: boolean;
}

export interface BookingExtensionReview {
  readonly bookingId: string;
  readonly bookingReference: string;
  readonly status: BookingStatus;
  readonly currencyCode: string;
  readonly businessDate: string;
  readonly arrivalDate: string;
  readonly roomId: string;
  readonly roomNumber: string;
  readonly previousDepartureDate: string;
  readonly newDepartureDate: string;
  readonly changedFields: readonly AuditChangedField[];
  readonly existingNights: readonly ModificationNight[];
  readonly addedNights: readonly ModificationNight[];
  readonly previousTotal: string;
  readonly newTotal: string;
  readonly totalChanged: boolean;
  readonly confirmationRequired: boolean;
  readonly paymentTotal: string;
  readonly outstandingBalance: string;
  readonly overpaymentAmount: string;
}

export interface BookingExtensionOutcome {
  readonly booking: Booking;
  readonly review: BookingExtensionReview;
}

export interface EarlyCheckOutCommand {
  readonly confirmTotalChange?: boolean;
}

export interface EarlyCheckOutReview {
  readonly sameDay: boolean;
  readonly bookingId: string;
  readonly bookingReference: string;
  readonly status: BookingStatus;
  readonly currencyCode: string;
  readonly businessDate: string;
  readonly arrivalDate: string;
  readonly roomId: string;
  readonly roomNumber: string;
  readonly previousDepartureDate: string;
  readonly newDepartureDate: string;
  readonly changedFields: readonly AuditChangedField[];
  readonly retainedNights: readonly ModificationNight[];
  readonly removedNights: readonly ModificationNight[];
  readonly previousTotal: string;
  readonly newTotal: string;
  readonly totalChanged: boolean;
  readonly confirmationRequired: boolean;
  readonly paymentTotal: string;
  readonly outstandingBalance: string;
  readonly overpaymentAmount: string;
}

export interface EarlyCheckOutOutcome {
  readonly booking: Booking;
  readonly review: EarlyCheckOutReview;
}
