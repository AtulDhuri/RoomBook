import { Inject, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, Repository } from "typeorm";

import { PropertySettings } from "./property-settings.entity";
import { SERVER_CLOCK, ServerClock } from "./server-clock";

export const PROPERTY_SETTINGS_SINGLETON_ID = 1;

/** Safe startup/runtime failure when the seeded singleton row is unavailable. */
export class PropertySettingsUnavailableError extends Error {
  constructor() {
    super(
      "Property settings are unavailable. Verify the additive Phase 2 migration completed and the singleton settings row exists.",
    );
    this.name = "PropertySettingsUnavailableError";
  }
}

/**
 * Reads the singleton currency and business time zone and derives
 * Business_Date from the injectable server clock.
 *
 * `Intl.DateTimeFormat.formatToParts` performs the time-zone conversion for
 * the current instant. No request-supplied date, time, zone, or currency is
 * consulted. The formatted result is a canonical `YYYY-MM-DD` calendar date.
 */
@Injectable()
export class PropertySettingsService {
  constructor(
    @InjectRepository(PropertySettings)
    private readonly settingsRepository: Repository<PropertySettings>,
    @Inject(SERVER_CLOCK)
    private readonly serverClock: ServerClock,
  ) {}

  /**
   * A caller that is inside a transaction must pass its `manager`. Reading
   * through the default repository would take a second pool connection while
   * the first is held, which exhausts the pool under concurrent writes.
   */
  async getSettings(manager?: EntityManager): Promise<PropertySettings> {
    const repository =
      manager === undefined
        ? this.settingsRepository
        : manager.getRepository(PropertySettings);
    const settings = await repository.findOne({
      where: { id: PROPERTY_SETTINGS_SINGLETON_ID },
    });

    if (
      settings === null ||
      typeof settings.currencyCode !== "string" ||
      settings.currencyCode.trim().length === 0 ||
      typeof settings.businessTimezone !== "string" ||
      settings.businessTimezone.trim().length === 0
    ) {
      throw new PropertySettingsUnavailableError();
    }

    return settings;
  }

  async getCurrencyCode(): Promise<string> {
    return (await this.getSettings()).currencyCode;
  }

  async getBusinessTimezone(): Promise<string> {
    return (await this.getSettings()).businessTimezone;
  }

  /**
   * Derives the current Business_Date from the server clock in the seeded
   * property time zone. The only supported seeded zone is Asia/Kolkata.
   */
  async getBusinessDate(manager?: EntityManager): Promise<string> {
    const settings = await this.getSettings(manager);
    const timeZone = settings.businessTimezone;

    let parts: Intl.DateTimeFormatPart[];
    try {
      parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(this.serverClock.now());
    } catch {
      throw new PropertySettingsUnavailableError();
    }

    const values = new Map<string, string>();
    for (const part of parts) {
      if (part.type === "year" || part.type === "month" || part.type === "day") {
        values.set(part.type, part.value);
      }
    }

    const year = values.get("year");
    const month = values.get("month");
    const day = values.get("day");

    if (
      year === undefined ||
      month === undefined ||
      day === undefined ||
      !/^[0-9]{4}$/.test(year) ||
      !/^[0-9]{2}$/.test(month) ||
      !/^[0-9]{2}$/.test(day)
    ) {
      throw new PropertySettingsUnavailableError();
    }

    return `${year}-${month}-${day}`;
  }
}
