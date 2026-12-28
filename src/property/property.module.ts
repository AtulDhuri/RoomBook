import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { PropertySettings } from "./property-settings.entity";
import { PropertySettingsService } from "./property-settings.service";
import { SERVER_CLOCK, SYSTEM_SERVER_CLOCK } from "./server-clock";

/**
 * Singleton property settings slice.
 *
 * Exports the settings reader for later Pricing, Booking, stay, and
 * cancellation services. It registers no controller or route and reads no
 * environment variable beyond the shared validated configuration.
 */
@Module({
  imports: [TypeOrmModule.forFeature([PropertySettings])],
  providers: [
    PropertySettingsService,
    {
      provide: SERVER_CLOCK,
      useValue: SYSTEM_SERVER_CLOCK,
    },
  ],
  exports: [PropertySettingsService],
})
export class PropertyModule {}
