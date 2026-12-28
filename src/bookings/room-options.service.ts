import { Injectable } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";
import { parseTaxRule } from "../billing/tax";
import { PropertySettingsService } from "../property/property-settings.service";
import { Room } from "../rooms/room.entity";
import {
  AvailabilityService,
  AvailabilityValidationError,
  validateStayInterval,
} from "./availability.service";
import { BookingService } from "./booking.service";

export interface RoomOption {
  readonly id: string;
  readonly roomNumber: string;
  readonly roomType: string | null;
  readonly capacity: number;
  readonly available: boolean;
  /** Exact decimal strings for the whole requested stay. */
  readonly stayTotal: string;
  readonly lowestNightlyRate: string;
  readonly highestNightlyRate: string;
}

export interface RoomOptions {
  readonly arrivalDate: string;
  readonly departureDate: string;
  readonly nights: number;
  /** Empty when no tax applies. */
  readonly taxName: string;
  readonly taxAdded: boolean;
  readonly rooms: readonly RoomOption[];
}

/**
 * The room cards on the booking forms. It is advisory and takes no lock:
 * saving a booking checks availability again inside its own transaction.
 */
@Injectable()
export class RoomOptionsService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly availability: AvailabilityService,
    private readonly bookings: BookingService,
    private readonly settings: PropertySettingsService,
  ) {}

  /** A walk-in passes no arrival date and arrives on the business date. */
  async forStay(
    requestedArrival: unknown,
    requestedDeparture: unknown,
  ): Promise<RoomOptions> {
    const businessDate = await this.settings.getBusinessDate();
    const arrivalDate = (requestedArrival ?? businessDate) as string;
    const departureDate = requestedDeparture as string;
    const nights = validateStayInterval(arrivalDate, departureDate);
    if (arrivalDate < businessDate) {
      throw new AvailabilityValidationError(
        "arrivalDate",
        "Check-in cannot be before today.",
      );
    }

    const free = await this.availability.findAvailableRooms(
      arrivalDate,
      departureDate,
      1,
    );
    const freeIds = new Set(free.map((room) => room.id));
    const rooms = await this.dataSource.manager.find(Room, {
      where: { isActive: true },
    });
    rooms.sort((left, right) =>
      left.roomNumber.localeCompare(right.roomNumber, "en", { numeric: true }),
    );

    const tax = parseTaxRule((await this.settings.getSettings()).taxRule);
    const taxRule = tax === null || tax.mode === "none" ? null : tax;

    const options = await Promise.all(
      rooms.map(async (room) => {
        const priced = await this.bookings.priceStay(
          this.dataSource.manager,
          room,
          arrivalDate,
          departureDate,
          nights,
          taxRule,
        );
        const rates = [...priced.nights].sort(
          (left, right) => left.minorUnits - right.minorUnits,
        );
        return {
          id: room.id,
          roomNumber: room.roomNumber,
          roomType: room.roomType,
          capacity: room.capacity,
          available: freeIds.has(room.id),
          stayTotal: priced.accommodationTotal,
          lowestNightlyRate: rates[0].nightlyRate,
          highestNightlyRate: rates[rates.length - 1].nightlyRate,
        };
      }),
    );
    return {
      arrivalDate,
      departureDate,
      nights,
      taxName: taxRule?.name ?? "",
      taxAdded: taxRule?.mode === "added",
      rooms: options,
    };
  }
}
