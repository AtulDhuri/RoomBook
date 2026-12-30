import { Module } from "@nestjs/common";

import { CsrfService } from "../auth/csrf.service";
import { DashboardModule } from "../dashboard/dashboard.module";
import { HomeController } from "./home.controller";

/**
 * Authenticated landing-page slice.
 *
 * The controller owns only the GET / route. Authentication and role guards are
 * registered globally, and the route's explicit @Roles metadata supplies the
 * permission contract. CsrfService is stateless and is provided here so the
 * shared layout can render the session-bound logout form value.
 */
@Module({
  imports: [DashboardModule],
  controllers: [HomeController],
  providers: [CsrfService],
})
export class HomeModule {}

/** Alias for callers that name the module after the landing page. */
export { HomeModule as LandingModule };
