import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { AuditOutcome } from "../audit/audit-event.entity";
import { AuditAction, AuditService } from "../audit/audit.service";
import { PropertySettings } from "../property/property-settings.entity";
import { PROPERTY_SETTINGS_SINGLETON_ID } from "../property/property-settings.service";
import type { HotelDetails } from "./hotel-details.dto";

export interface HotelSettingsMutationContext {
  readonly sourceIp: string;
  readonly actorStaffAccountId: string | null;
}

@Injectable()
export class HotelSettingsService {
  constructor(
    @InjectRepository(PropertySettings)
    private readonly settingsRows: Repository<PropertySettings>,
    private readonly audit: AuditService,
  ) {}

  async updateHotelDetails(details: HotelDetails, context: HotelSettingsMutationContext): Promise<void> {
    const now = new Date();
    await this.settingsRows.manager.transaction(async (manager) => {
      await manager.update(PropertySettings, { id: PROPERTY_SETTINGS_SINGLETON_ID }, { ...details, updatedAt: now });
      await this.audit.record(
        {
          action: AuditAction.PropertySettingsUpdated,
          outcome: AuditOutcome.Success,
          sourceIp: context.sourceIp,
          actorStaffAccountId: context.actorStaffAccountId,
          actorLoginIdentifier: null,
          occurredAt: now,
          metadata: { changedFields: ["hotelDetails", "accommodationSacCode"] },
        },
        manager,
      );
    });
  }
}
