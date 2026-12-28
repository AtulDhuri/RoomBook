// Load the local .env before any configuration is read. Real process
// environment values take precedence and no values are logged.
import "./config/load-env";

import { NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import { join } from "node:path";
import { DataSource } from "typeorm";

import {
  registerAdminPathAuthorizationMiddleware,
  registerLegacyAdminRedirectMiddleware,
} from "./auth/admin-path-authorization.middleware";
import { SessionRecord } from "./auth/session-record.entity";
import { SessionService } from "./auth/session.service";
import { registerSessionMiddleware } from "./auth/session.middleware";
import { createHiddenLoginMiddleware, readLoginPaths } from "./auth/hidden-login";
import { AppModule } from "./app.module";
import { configureCommonHttp } from "./common/http/common-http.setup";
import { configureHandlebarsViews } from "./common/views/handlebars-view";
import { ValidatedEnvironment } from "./config/app-config";
import {
  EnvironmentValidationError,
  loadValidatedEnvironment,
} from "./config/env.validation";
import {
  DatabaseConnectionError,
} from "./database/data-source";

/**
 * Bootstrap-only settings must not remain available to the normal HTTP
 * process. The one-time Administrator command runs as its own process and
 * reads these values directly; HTTP startup never requires or exposes them.
 */
const BOOTSTRAP_ONLY_ENVIRONMENT_SETTINGS = [
  "INITIAL_ADMIN_LOGIN",
  "INITIAL_ADMIN_PASSWORD",
  "INITIAL_ADMIN_DISPLAY_NAME",
] as const;

function removeBootstrapCredentialsFromHttpProcess(): void {
  for (const setting of BOOTSTRAP_ONLY_ENVIRONMENT_SETTINGS) {
    delete process.env[setting];
  }
}

/**
 * Writes only the invalid setting name and validation rule. The supplied
 * environment value is never part of EnvironmentValidationError and is
 * deliberately never printed.
 */
function reportEnvironmentValidationFailure(
  error: EnvironmentValidationError,
): void {
  const diagnostics = error.issues
    .map((issue) => `${issue.setting}: ${issue.rule}`)
    .join("\n");

  process.stderr.write(
    `Environment configuration is invalid.\n${diagnostics}\n`,
  );
}

/**
 * DatabaseConnectionError is constructed with a fixed message. Driver
 * connection errors are never printed because they can contain the configured
 * password or other connection settings.
 */
function reportDatabaseConnectionFailure(
  error: DatabaseConnectionError,
): void {
  process.stderr.write(`${error.message}\n`);
}

async function bootstrap(): Promise<void> {
  removeBootstrapCredentialsFromHttpProcess();

  // Validate the complete environment before constructing the application or
  // opening the HTTP listener. Only derived key material is passed onward.
  const validated: ValidatedEnvironment = loadValidatedEnvironment();

  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.register(validated),
    { bodyParser: false },
  );

  configureCommonHttp(app);

  configureHandlebarsViews(app, {
    viewsDirectory: join(__dirname, "views"),
  });

  // Adapter-level ordering point: session resolution and the method-agnostic
  // AdminPathAuthorizationMiddleware are registered on the underlying HTTP
  // adapter with app.use() before app.init()/app.listen(). They therefore run
  // before Nest route/controller resolution and before CommonHttpModule's
  // terminal FINAL_NOT_FOUND_BOUNDARY (installed from OnModuleInit), including
  // for method mismatches and wholly unregistered paths.
  const httpAdapter = app.getHttpAdapter();
  const dataSource = app.get(DataSource, { strict: false });
  const sessionService = new SessionService(
    dataSource.getRepository(SessionRecord),
    validated.sessionTokenLookupKey,
    validated.config,
  );

  registerSessionMiddleware(
    httpAdapter,
    sessionService,
    validated.config,
  );
  const production = validated.config.nodeEnv === "production";
  const loginPaths = readLoginPaths(process.env, production);
  if (loginPaths !== null) {
    app.use(
      createHiddenLoginMiddleware(
        loginPaths,
        validated.sessionTokenLookupKey,
        production || validated.config.session.cookieSecure,
      ),
    );
  }
  registerAdminPathAuthorizationMiddleware(httpAdapter);
  registerLegacyAdminRedirectMiddleware(httpAdapter);

  await app.listen(validated.config.port);
}

void bootstrap().catch((error: unknown) => {
  if (error instanceof EnvironmentValidationError) {
    reportEnvironmentValidationFailure(error);
  } else if (error instanceof DatabaseConnectionError) {
    reportDatabaseConnectionFailure(error);
  } else {
    // Do not print arbitrary startup errors here: their messages can contain
    // connection details or other operator-supplied values.
    process.stderr.write("Application startup failed.\n");
  }

  process.exitCode = 1;
});