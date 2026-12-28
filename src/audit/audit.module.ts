import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { CsrfService } from "../auth/csrf.service";
import { AuditEvent } from "./audit-event.entity";
import { AuditController } from "./audit.controller";
import { AuditService } from "./audit.service";

/**
 * Audit persistence and Administrator query wiring.
 *
 * The root application imports this module alongside authentication and
 * staff administration. Audit recording remains available to those modules
 * through their existing providers; this module owns the query route.
 */
@Module({
  imports: [TypeOrmModule.forFeature([AuditEvent])],
  controllers: [AuditController],
  providers: [AuditService, CsrfService],
  exports: [AuditService],
})
export class AuditModule {}

export { AuditModule as AuditHttpModule };
