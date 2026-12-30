// Load the local .env before any configuration is read. Real process
// environment values take precedence and no values are logged.
import "./config/load-env";

import { NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import type { NextFunction, Request, Response } from "express";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DataSource } from "typeorm";

import {
  registerAdminPathAuthorizationMiddleware,
  registerLegacyAdminRedirectMiddleware,
} from "./auth/admin-path-authorization.middleware";
import { SessionRecord } from "./auth/session-record.entity";
import { SessionService } from "./auth/session.service";
import {
  getRequestSession,
  registerSessionMiddleware,
} from "./auth/session.middleware";
import { createHiddenLoginMiddleware, readLoginPaths } from "./auth/hidden-login";
import { AppModule } from "./app.module";
import { configureCommonHttp } from "./common/http/common-http.setup";
import { configureDesktopOnly } from "./common/http/desktop-only";
import { configureTransportSecurity } from "./common/http/transport-security";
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
  "DB_MIGRATION_USERNAME",
  "DB_MIGRATION_PASSWORD",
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

  const production = validated.config.nodeEnv === "production";
  // Checked before connecting, so a missing value is reported by name.
  let loginPaths: ReturnType<typeof readLoginPaths>;
  try {
    loginPaths = readLoginPaths(process.env, production);
  } catch {
    throw new EnvironmentValidationError([
      {
        setting: "ADMIN_LOGIN_PATH, STAFF_LOGIN_PATH",
        rule: "must be two different private paths of 16 to 81 characters",
      },
    ]);
  }

  const { tlsCertPath, tlsKeyPath } = validated.config.http ?? {};
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.register(validated),
    {
      bodyParser: false,
      ...(tlsCertPath !== undefined && tlsKeyPath !== undefined
        ? {
            httpsOptions: {
              cert: readFileSync(tlsCertPath),
              key: readFileSync(tlsKeyPath),
            },
          }
        : {}),
    },
  );
  // Close the database pool cleanly when a supervisor stops the process.
  app.enableShutdownHooks();

  configureTransportSecurity(app, validated.config);
  configureCommonHttp(app);
  configureDesktopOnly(app, validated.config);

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

  // Anonymous visitors get the public landing page. A resolved session keeps
  // the original authenticated root dashboard and post-login destination.
  app.use((request: Request, response: Response, next: NextFunction) => {
    const signedIn = getRequestSession(request)?.account !== null &&
      getRequestSession(request)?.account !== undefined;
    if (
      (request.method !== "GET" && request.method !== "HEAD") ||
      request.path !== "/" ||
      signedIn
    ) {
      next();
      return;
    }

    response
      .status(200)
      .type("html")
      .send(
        '<!doctype html><html><body bgcolor="#ffffff" text="#000000"><small>Hello World</small></body></html>',
      );
  });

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

  const host = validated.config.http?.host;
  if (host === undefined) {
    await app.listen(validated.config.port);
  } else {
    await app.listen(validated.config.port, host);
  }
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
  // An open database pool would otherwise keep a failed process alive, and a
  // supervisor only restarts a process that has exited.
  setTimeout(() => process.exit(1), 500).unref();
});