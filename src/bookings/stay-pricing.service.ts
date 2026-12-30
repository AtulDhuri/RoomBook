import { Injectable } from "@nestjs/common";
import { EntityManager } from "typeorm";

import { stayTax, TaxRule } from "../billing/tax";
import { RoomPriceOverride } from "../rooms/room-price-override.entity";
import { Room } from "../rooms/room.entity";
import { parseExactRoomRate } from "../rooms/room-validation";

const MILLISECONDS_PER_DAY = 86_400_000;

/** One priced Night produced by `StayPricingService.priceStay`. */
export interface PricedNight {
  readonly stayDate: string;
  readonly minorUnits: number;
  /** Exact two-fractional-digit decimal string. */
  readonly nightlyRate: string;
}

/** Complete repricing result for one Room and Stay_Interval. */
export interface PricedStay {
  readonly nights: readonly PricedNight[];
  readonly totalMinorUnits: number;
  /** Exact two-fractional-digit decimal string. */
  readonly accommodationTotal: string;
}

export interface ExactRate {
  readonly minorUnits: number;
  readonly normalized: string;
}

export function exactStoredRate(value: string, label: string): ExactRate {
  const rate = parseExactRoomRate(typeof value === "string" ? value : String(value));

  if (rate === null) {
    throw new Error(`A stored ${label} is not an exact decimal value.`);
  }

  return rate;
}

export function formatMinorUnits(minorUnits: number): string {
  if (!Number.isSafeInteger(minorUnits) || minorUnits < 0) {
    throw new Error("The accommodation total is outside the safe range.");
  }

  const major = Math.floor(minorUnits / 100);
  const fraction = String(minorUnits % 100).padStart(2, "0");
  return `${major}.${fraction}`;
}

export function enumerateNights(arrivalDate: string, nightCount: number): string[] {
  const arrival = Date.UTC(
    Number(arrivalDate.slice(0, 4)),
    Number(arrivalDate.slice(5, 7)) - 1,
    Number(arrivalDate.slice(8, 10)),
  );
  const nights: string[] = [];

  for (let index = 0; index < nightCount; index += 1) {
    nights.push(new Date(arrival + index * MILLISECONDS_PER_DAY).toISOString().slice(0, 10));
  }

  return nights;
}

/** Read-only stay pricing using the caller's EntityManager. */
@Injectable()
export class StayPricingService {
  async priceStay(
    manager: EntityManager,
    room: Pick<Room, "id" | "baseNightlyRate">,
    arrivalDate: string,
    departureDate: string,
    nightCount: number,
    taxRule: TaxRule | null = null,
    agreedRate: string | null = null,
  ): Promise<PricedStay> {
    const nights = enumerateNights(arrivalDate, nightCount);
    const overrides = await this.findApplicableOverrides(manager, room.id, arrivalDate, departureDate);
    const baseRate = exactStoredRate(room.baseNightlyRate, "room base nightly rate");
    const pricedNights = nights.map((night) => {
      const override = overrides.find((candidate) => candidate.startDate <= night && candidate.endDate > night);
      const rate = agreedRate
        ? exactStoredRate(agreedRate, "agreed price")
        : override
          ? exactStoredRate(override.nightlyRate, "price override")
          : baseRate;

      return {
        stayDate: night,
        minorUnits: rate.minorUnits,
        nightlyRate: rate.normalized,
      };
    });
    const totalMinorUnits = stayTax(
      pricedNights.map((night) => night.minorUnits),
      taxRule,
    ).total;

    return {
      nights: pricedNights,
      totalMinorUnits,
      accommodationTotal: formatMinorUnits(totalMinorUnits),
    };
  }

  private async findApplicableOverrides(
    manager: EntityManager,
    roomId: string,
    arrivalDate: string,
    departureDate: string,
  ): Promise<RoomPriceOverride[]> {
    return manager
      .createQueryBuilder(RoomPriceOverride, "priceOverride")
      .where("priceOverride.roomId = :roomId", { roomId })
      .andWhere("priceOverride.startDate < :departureDate", {
        departureDate,
      })
      .andWhere("priceOverride.endDate > :arrivalDate", { arrivalDate })
      .orderBy("priceOverride.startDate", "DESC")
      .addOrderBy("priceOverride.id", "ASC")
      .getMany();
  }
}
