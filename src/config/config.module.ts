import { DynamicModule, Module } from "@nestjs/common";

import { ValidatedEnvironment } from "./app-config";
import { APP_CONFIG, SESSION_TOKEN_LOOKUP_KEY } from "./config.tokens";

/**
 * Exposes startup-validated configuration through Nest dependency injection.
 *
 * The ValidatedEnvironment is supplied by the HTTP entrypoint after
 * loadValidatedEnvironment() succeeds, so the listener is never opened with
 * missing or invalid settings. Later modules can inject APP_CONFIG for
 * database/session/cookie/rate-limit policy and SESSION_TOKEN_LOOKUP_KEY for
 * session-token lookup hashing.
 */
@Module({})
export class AppConfigModule {
  static register(validated: ValidatedEnvironment): DynamicModule {
    return {
      module: AppConfigModule,
      providers: [
        {
          provide: APP_CONFIG,
          useValue: validated.config,
        },
        {
          provide: SESSION_TOKEN_LOOKUP_KEY,
          useValue: validated.sessionTokenLookupKey,
        },
      ],
      exports: [APP_CONFIG, SESSION_TOKEN_LOOKUP_KEY],
    };
  }
}
