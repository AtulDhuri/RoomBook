import { randomUUID } from "node:crypto";

import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { EntityManager, In } from "typeorm";

import { AuditAction, AuditService } from "../audit/audit.service";
import { AuditOutcome } from "../audit/audit-event.entity";
import { parseTaxRule } from "../billing/tax";
import { CancellationPolicy } from "../cancellation-policies/cancellation-policy.entity";
import { Guest } from "../guests/guest.entity";
import { PropertySettingsService } from "../property/property-settings.service";
import { SERVER_CLOCK, ServerClock } from "../property/server-clock";
import { Room } from "../rooms/room.entity";
import { AvailabilityService } from "./availability.service";
import { agreedStay, inclusiveTaxRule, splitRupees } from "./agreed-price";
import { ValidatedBookingCommand, validateAdvanceCommand, validateWalkInCommand } from "./booking-command.validation";
import {
  BookingCancellationPolicyInactiveError,
  BookingCancellationPolicyNotFoundError,
  BookingGuestInactiveError,
  BookingGuestNotFoundError,
  BookingInventoryConflictError,
  BookingRoomInactiveError,
  BookingRoomNotFoundError,
  BookingValidationError,
} from "./booking-creation.errors";
import type {
  BookingActorContext,
  CreateAdvanceBookingCommand,
  CreateRoomBookingsCommand,
  CreateWalkInBookingCommand,
  ResolvedActor,
  RoomBookingExtras,
} from "./booking-creation.models";
import { resolveActor, resolveSourceIp } from "./booking-context.validation";
import { allocateGuests } from "./guest-allocation";
import { BookingNightlyRate } from "./booking-nightly-rate.entity";
import { Booking, BookingStatus, INVENTORY_OCCUPYING_BOOKING_STATUSES } from "./booking.entity";
import { BookingReferenceService } from "./booking-reference.service";
import { InventoryLockService } from "./inventory-lock.service";
import { exactStoredRate, StayPricingService } from "./stay-pricing.service";

export {
  enumerateNights,
  ExactRate,
  exactStoredRate,
  formatMinorUnits,
  PricedNight,
  PricedStay,
} from "./stay-pricing.service";

export {
  BookingCancellationPolicyInactiveError,
  BookingCancellationPolicyNotFoundError,
  BookingGuestInactiveError,
  BookingGuestNotFoundError,
  BookingInventoryConflictError,
  BookingRoomInactiveError,
  BookingRoomNotFoundError,
  BookingValidationError,
} from "./booking-creation.errors";
export type {
  BookingActorContext,
  BookingFieldIssue,
  CreateAdvanceBookingCommand,
  CreateRoomBookingsCommand,
  CreateWalkInBookingCommand,
  ResolvedActor,
  RoomBookingExtras,
} from "./booking-creation.models";
export { resolveActor, resolveSourceIp } from "./booking-context.validation";
export { validateStayDates } from "./booking-command.validation";

/**
 * Transactional advance and walk-in Booking creation.
 *
 * InventoryLockService owns the transaction and the Room lock. Every
 * guest/room/policy read, overlap check, pricing query, snapshot insert, and
 * audit write uses that transaction's EntityManager. The Booking_Reference
 * service supplies a database-unique reference without opening a nested
 * transaction, and an overlap conflict returns before any write.
 */
@Injectable()
export class BookingService {
  constructor(
    private readonly inventoryLocks: InventoryLockService,
    private readonly bookingReferences: BookingReferenceService,
    private readonly availability: AvailabilityService,
    private readonly stayPricing: StayPricingService,
    private readonly propertySettings: PropertySettingsService,
    private readonly audit: AuditService,
    @Inject(SERVER_CLOCK)
    private readonly serverClock: ServerClock,
  ) {}

  async createAdvanceBooking(
    command: CreateAdvanceBookingCommand,
    actorContext: BookingActorContext,
  ): Promise<Booking> {
    const actor = resolveActor(actorContext);
    const sourceIp = resolveSourceIp(actorContext);
    const now = this.serverClock.now();
    const [businessDate, currencyCode] = await Promise.all([
      this.propertySettings.getBusinessDate(),
      this.propertySettings.getCurrencyCode(),
    ]);
    const validated = validateAdvanceCommand(command, businessDate);

    return this.createBooking(validated, actor, sourceIp, currencyCode, now, false);
  }

  async createWalkInBooking(command: CreateWalkInBookingCommand, actorContext: BookingActorContext): Promise<Booking> {
    const actor = resolveActor(actorContext);
    const sourceIp = resolveSourceIp(actorContext);
    const now = this.serverClock.now();
    const [businessDate, currencyCode] = await Promise.all([
      this.propertySettings.getBusinessDate(),
      this.propertySettings.getCurrencyCode(),
    ]);
    const validated = validateWalkInCommand(command, businessDate);

    return this.createBooking(validated, actor, sourceIp, currencyCode, now, true);
  }

  /**
   * Creates one Booking per selected room in a single transaction: either all
   * are saved or none. All Room rows are locked before any check, so two
   * requests for the same room cannot both succeed.
   *
   * `createGuest` saves a new guest inside that transaction and returns the id
   * to book, replacing `command.guestId`. A failed booking leaves no guest.
   */
  async createRoomBookings(
    command: CreateRoomBookingsCommand,
    actorContext: BookingActorContext,
    walkIn: boolean,
    createGuest?: (manager: EntityManager) => Promise<string>,
    extras: RoomBookingExtras = {},
  ): Promise<Booking[]> {
    const actor = resolveActor(actorContext);
    const sourceIp = resolveSourceIp(actorContext);
    const now = this.serverClock.now();
    const [businessDate, currencyCode] = await Promise.all([
      this.propertySettings.getBusinessDate(),
      this.propertySettings.getCurrencyCode(),
    ]);
    const { roomIds, ...shared } = command;
    if (!Array.isArray(roomIds) || roomIds.length === 0) {
      throw new BookingValidationError([{ field: "roomId", rule: "Choose at least one room." }]);
    }
    const perRoom = [...new Set(roomIds)].map((roomId) => {
      const single = { ...shared, roomId, arrivalDate: shared.arrivalDate ?? "" };
      return walkIn ? validateWalkInCommand(single, businessDate) : validateAdvanceCommand(single, businessDate);
    });

    return this.inventoryLocks.runWithInventoryLocks(
      perRoom.map((stay) => stay.roomId),
      null,
      async (manager) => {
        const rooms: Room[] = [];
        for (const stay of perRoom) {
          const room = await manager.findOne(Room, {
            where: { id: stay.roomId },
          });
          if (room === null) {
            throw new BookingRoomNotFoundError();
          }
          rooms.push(room);
        }

        // A single room keeps the party as entered and is checked as before.
        const shares =
          perRoom.length === 1
            ? [perRoom[0]]
            : allocateGuests(
                rooms.map((room) => room.capacity),
                perRoom[0].adultCount,
                perRoom[0].childCount,
              );
        if (shares === null) {
          throw new BookingValidationError([
            {
              field: "childCount",
              rule: "These rooms cannot take that many people. Choose another room, and give each room an adult.",
            },
          ]);
        }

        const newGuestId = createGuest === undefined ? null : await createGuest(manager);

        // Rooms share the agreed total in proportion to their standard totals.
        let agreed: number[] | null = null;
        if (extras.agreedTotal !== undefined) {
          const tax = parseTaxRule((await this.propertySettings.getSettings(manager)).taxRule);
          const weights: number[] = [];
          for (const [index, stay] of perRoom.entries()) {
            const standard = await this.stayPricing.priceStay(
              manager,
              rooms[index],
              stay.arrivalDate,
              stay.departureDate,
              stay.nightCount,
              tax,
            );
            weights.push(standard.totalMinorUnits);
          }
          agreed = splitRupees(extras.agreedTotal, weights);
        }

        const bookings: Booking[] = [];
        for (const [index, stay] of perRoom.entries()) {
          try {
            bookings.push(
              await this.writeBooking(
                manager,
                {
                  ...stay,
                  guestId: newGuestId ?? stay.guestId,
                  adultCount: shares[index].adultCount,
                  childCount: shares[index].childCount,
                },
                actor,
                sourceIp,
                currencyCode,
                now,
                walkIn,
                agreed?.[index] ?? null,
              ),
            );
          } catch (error) {
            if (error instanceof BookingInventoryConflictError) {
              // A repeat of a submission whose reply was lost lands here.
              // Say the booking exists rather than that nothing was saved.
              const saved = await this.findSameBooking(manager, {
                ...stay,
                guestId: newGuestId ?? stay.guestId,
              });
              if (saved !== null) {
                throw new ConflictException(
                  `This booking already exists: ${saved.bookingReference}, Room ${rooms[index].roomNumber}. ` +
                    "No second booking was made.",
                );
              }
              throw new ConflictException(
                `Room ${rooms[index].roomNumber} is no longer free for these dates. Nothing was saved.`,
              );
            }
            throw error;
          }
        }
        await extras.onCreated?.(manager, bookings);
        return bookings;
      },
    );
  }

  /**
   * The active booking of this room for exactly these dates and this guest.
   * A new guest typed again counts as the same person only when both the name
   * and the phone number match.
   */
  private async findSameBooking(
    manager: EntityManager,
    stay: Pick<ValidatedBookingCommand, "guestId" | "roomId" | "arrivalDate" | "departureDate">,
  ): Promise<Booking | null> {
    const booking = await manager.findOne(Booking, {
      where: {
        roomId: stay.roomId,
        arrivalDate: stay.arrivalDate,
        departureDate: stay.departureDate,
        status: In([...INVENTORY_OCCUPYING_BOOKING_STATUSES]),
      },
    });
    if (booking === null) {
      return null;
    }
    if (booking.guestId === stay.guestId) {
      return booking;
    }
    const identity = async (id: string): Promise<string | null> => {
      const guest = await manager.findOne(Guest, { where: { id } });
      const phone = (guest?.phone ?? "").replace(/\D/g, "").slice(-10);
      return guest === null || phone === ""
        ? null
        : `${guest.fullName.trim().replace(/\s+/g, " ").toLowerCase()}|${phone}`;
    };
    const wanted = await identity(stay.guestId);
    return wanted !== null && wanted === (await identity(booking.guestId)) ? booking : null;
  }

  private async createBooking(
    validated: ValidatedBookingCommand,
    actor: ResolvedActor,
    sourceIp: string,
    currencyCode: string,
    now: Date,
    walkIn: boolean,
  ): Promise<Booking> {
    return this.inventoryLocks.runWithInventoryLocks([validated.roomId], null, (manager) =>
      this.writeBooking(manager, validated, actor, sourceIp, currencyCode, now, walkIn),
    );
  }

  /** Checks and writes one Booking. The caller holds the Room lock. */
  private async writeBooking(
    manager: EntityManager,
    validated: ValidatedBookingCommand,
    actor: ResolvedActor,
    sourceIp: string,
    currencyCode: string,
    now: Date,
    walkIn: boolean,
    agreedTotal: number | null = null,
  ): Promise<Booking> {
    const guest = await manager.findOne(Guest, {
      where: { id: validated.guestId },
      lock: { mode: "pessimistic_write" },
    });

    if (guest === null) {
      throw new BookingGuestNotFoundError();
    }
    if (guest.isActive !== true) {
      throw new BookingGuestInactiveError();
    }

    const room = await manager.findOne(Room, {
      where: { id: validated.roomId },
    });

    if (room === null) {
      throw new BookingRoomNotFoundError();
    }
    if (room.isActive !== true) {
      throw new BookingRoomInactiveError();
    }

    if (validated.adultCount + validated.childCount > room.capacity) {
      throw new BookingValidationError([
        {
          field: "childCount",
          rule: "This room cannot take that many people. Choose a bigger room or more rooms.",
        },
      ]);
    }

    const policy = await manager.findOne(CancellationPolicy, {
      where: { id: validated.policyId },
    });

    if (policy === null) {
      throw new BookingCancellationPolicyNotFoundError();
    }
    if (policy.isActive !== true) {
      throw new BookingCancellationPolicyInactiveError();
    }

    const overlaps = await this.availability.findOverlappingBookingsForUpdate(
      validated.roomId,
      validated.arrivalDate,
      validated.departureDate,
      { manager },
    );

    if (overlaps.length > 0) {
      throw new BookingInventoryConflictError();
    }

    const settings = await this.propertySettings.getSettings(manager);
    const tax = parseTaxRule(settings.taxRule);
    const standardRule = tax === null || tax.mode === "none" ? null : tax;
    const agreed = agreedTotal === null ? null : agreedStay(agreedTotal, validated.nightCount);
    if (agreedTotal !== null && agreed === null) {
      throw new BookingValidationError([
        { field: "agreedTotal", rule: "Enter a total between ₹1 and ₹1,00,000 for each night." },
      ]);
    }
    const taxRule = agreed === null ? standardRule : inclusiveTaxRule(standardRule);
    const priced = await this.stayPricing.priceStay(
      manager,
      room,
      validated.arrivalDate,
      validated.departureDate,
      validated.nightCount,
      taxRule,
    );
    const nightlyRates =
      agreed === null
        ? priced.nights
        : priced.nights.map((night, index) => ({ ...night, nightlyRate: agreed.nights[index] }));
    const policyCharge = exactStoredRate(policy.lateChargeValue, "cancellation policy charge");
    const status: BookingStatus = walkIn ? "checked_in" : "confirmed";

    const booking = new Booking();
    booking.id = randomUUID();
    booking.guestId = validated.guestId;
    booking.roomId = validated.roomId;
    booking.arrivalDate = validated.arrivalDate;
    booking.departureDate = validated.departureDate;
    booking.adultCount = validated.adultCount;
    booking.childCount = validated.childCount;
    booking.status = status;
    booking.currencyCode = currencyCode;
    booking.accommodationTotal = agreed?.total ?? priced.accommodationTotal;
    booking.taxRule = taxRule === null ? null : JSON.stringify(taxRule);
    booking.agreedNightlyRate = agreed?.nightlyRate ?? null;
    booking.cancellationPolicyId = policy.id;
    booking.cancellationPolicyName = policy.name;
    booking.cancellationCutoffDays = policy.cutoffDays;
    booking.cancellationChargeType = policy.lateChargeType;
    booking.cancellationChargeValue = policyCharge.normalized;
    booking.assessedCancellationCharge = null;
    booking.bookedAt = new Date(now.getTime());
    booking.checkedInAt = walkIn ? new Date(now.getTime()) : null;
    booking.checkedOutAt = null;
    booking.cancelledAt = null;
    booking.noShowAt = null;
    booking.createdByStaffAccountId = actor.staffAccountId;
    booking.updatedByStaffAccountId = actor.staffAccountId;
    booking.createdAt = new Date(now.getTime());
    booking.updatedAt = new Date(now.getTime());

    await this.saveBookingWithUniqueReference(manager, booking);

    const snapshots = nightlyRates.map((rate) => {
      const snapshot = new BookingNightlyRate();
      snapshot.bookingId = booking.id;
      snapshot.stayDate = rate.stayDate;
      snapshot.nightlyRate = rate.nightlyRate;
      return snapshot;
    });
    await manager.save(snapshots);

    const sharedMetadata = {
      bookingId: booking.id,
      bookingReference: booking.bookingReference,
      guestId: booking.guestId,
      roomId: booking.roomId,
    };

    await this.audit.record(
      {
        action: AuditAction.BookingCreated,
        outcome: AuditOutcome.Success,
        sourceIp,
        actorStaffAccountId: actor.staffAccountId,
        actorLoginIdentifier: actor.loginIdentifier,
        occurredAt: now,
        metadata: {
          ...sharedMetadata,
          changedFields: [
            "arrivalDate",
            "departureDate",
            "roomId",
            "status",
            ...(agreed === null ? [] : ["nightlyRate" as const]),
          ],
          newArrivalDate: booking.arrivalDate,
          newDepartureDate: booking.departureDate,
          newBookingStatus: status,
        },
      },
      manager,
    );

    if (walkIn) {
      await this.audit.record(
        {
          action: AuditAction.BookingCheckedIn,
          outcome: AuditOutcome.Success,
          sourceIp,
          actorStaffAccountId: actor.staffAccountId,
          actorLoginIdentifier: actor.loginIdentifier,
          occurredAt: now,
          metadata: {
            ...sharedMetadata,
            changedFields: ["status"],
            previousBookingStatus: "confirmed",
            newBookingStatus: status,
          },
        },
        manager,
      );
    }

    return booking;
  }

  private async saveBookingWithUniqueReference(manager: EntityManager, booking: Booking): Promise<void> {
    if (typeof this.bookingReferences.withUniqueReference === "function") {
      await this.bookingReferences.withUniqueReference(async (reference) => {
        booking.bookingReference = reference;
        await manager.save(booking);
        return booking;
      }, manager);
      return;
    }

    const reference = await this.bookingReferences.generate(manager);
    booking.bookingReference = reference;
    await manager.save(booking);
  }
}

export { BookingService as BookingsService };
