import { DynamicModule, Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { AuditEvent } from "../audit/audit-event.entity";
import { AuditService } from "../audit/audit.service";
import { CsrfService } from "../auth/csrf.service";
import { ValidatedEnvironment } from "../config/app-config";
import { AppConfigModule } from "../config/config.module";
import { CancellationPolicy } from "./cancellation-policy.entity";
import { CancellationPolicyService } from "./cancellation-policy.service";
import { CancellationPoliciesController } from "./cancellation-policies.controller";

/**
 * Administrator cancellation-policy HTTP slice.
 *
 * The module owns the cancellation-policy repository. AuditService receives
 * the existing AuditEvent repository so policy mutations share one
 * transaction through the transactional EntityManager.
 */
@Module({
  imports: [TypeOrmModule.forFeature([CancellationPolicy, AuditEvent])],
  controllers: [CancellationPoliciesController],
  providers: [
    CancellationPolicyService,
    AuditService,
    CsrfService,
  ],
  exports: [CancellationPolicyService],
})
export class CancellationPoliciesModule {
  static register(validated: ValidatedEnvironment): DynamicModule {
    return {
      module: CancellationPoliciesModule,
      imports: [AppConfigModule.register(validated)],
    };
  }
}

export {
  CancellationPoliciesModule as CancellationPolicyModule,
};