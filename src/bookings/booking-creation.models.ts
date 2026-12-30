import type { EntityManager } from "typeorm";

import type { Booking } from "./booking.entity";

/** Actor data resolved from the existing authenticated session. */
export interface BookingActorContext {
  readonly actorStaffAccountId?: string | null;
  readonly actorLoginIdentifier?: string | null;
  readonly sourceIp?: string;
  readonly requestId?: string;
}

export interface CreateAdvanceBookingCommand {
  readonly guestId: string;
  readonly roomId: string;
  readonly arrivalDate: string;
  readonly departureDate: string;
  readonly adultCount: number;
  readonly childCount: number;
  readonly cancellationPolicyId: string;
}

export interface CreateWalkInBookingCommand {
  readonly guestId: string;
  readonly roomId: string;
  readonly departureDate: string;
  readonly adultCount: number;
  readonly childCount: number;
  readonly cancellationPolicyId: string;
}

/** The same stay for one or more rooms. Guest counts are for the whole party. */
export type CreateRoomBookingsCommand = Omit<CreateAdvanceBookingCommand, "roomId" | "arrivalDate"> & {
  readonly roomIds: readonly string[];
  /** Ignored for a walk-in, which arrives on the business date. */
  readonly arrivalDate?: string;
};

/** An agreed total, and work that must commit together with the bookings. */
export interface RoomBookingExtras {
  /** Whole rupees for all the rooms and nights, tax included. */
  readonly agreedTotal?: number;
  readonly onCreated?: (manager: EntityManager, bookings: readonly Booking[]) => Promise<void>;
}

export interface BookingFieldIssue {
  readonly field: string;
  readonly rule: string;
}

export interface ResolvedActor {
  readonly staffAccountId: string;
  readonly loginIdentifier: string | null;
}
