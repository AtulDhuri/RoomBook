import { Module } from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";

import { FinalNotFoundBoundary } from "./http/final-not-found-boundary";
import { SafeHttpExceptionFilter } from "./http/safe-http-exception.filter";

/**
 * Common browser HTTP boundary: safe exception responses and the terminal
 * 404 handler. It contains no authentication, CSRF, or business behavior.
 */
@Module({
  providers: [
    {
      provide: APP_FILTER,
      useClass: SafeHttpExceptionFilter,
    },
    FinalNotFoundBoundary,
  ],
})
export class CommonHttpModule {}
