import { hkdfSync } from "node:crypto";

import {
  AppConfig,
  NodeEnvironment,
  SESSION_TOKEN_LOOKUP_CONTEXT_LABEL,
  SESSION_TOKEN_LOOKUP_KEY_BYTES,
  SessionTokenLookupKey,
  ValidatedEnvironment,
} from "./app-config";

const NODE_ENVIRONMENTS: readonly NodeEnvironment[] = [
  "development",
  "test",
  "production",
];

/**
 * Decimal-string allowlist for positive integers.
 *
 * It accepts only canonical unsigned decimal values greater than zero, which
 * rejects `0`, negatives, fractions, exponent notation, leading-zero padding,
 * whitespace, `NaN`, infinity, hexadecimal, and other numeric forms.
 */
const POSITIVE_DECIMAL_INTEGER = /^[1-9][0-9]*$/;

const MAX_TCP_PORT = 65535;
const MIN_PRODUCTION_SESSION_SECRET_BYTES = 32;

const DEFAULT_SESSION_IDLE_TIMEOUT_SECONDS = 1800;
const DEFAULT_SESSION_ABSOLUTE_TIMEOUT_SECONDS = 43200;
const DEFAULT_LOGIN_ACCOUNT_IP_MAX_FAILURES = 5;
const DEFAULT_LOGIN_IP_MAX_FAILURES = 20;
const DEFAULT_LOGIN_RATE_LIMIT_WINDOW_SECONDS = 900;

export interface EnvironmentValidationIssue {
  readonly setting: string;
  readonly rule: string;
}

/**
 * Startup configuration failure.
 *
 * Messages contain only setting names and validation rules. Supplied values
 * are deliberately never included so diagnostics cannot disclose secrets.
 */
export class EnvironmentValidationError extends Error {
  readonly issues: readonly EnvironmentValidationIssue[];

  constructor(issues: readonly EnvironmentValidationIssue[]) {
    const detail = issues
      .map((issue) => `${issue.setting}: ${issue.rule}`)
      .join("; ");

    super(`Environment configuration is invalid. ${detail}`);
    this.name = "EnvironmentValidationError";
    this.issues = issues;
  }
}

function addIssue(
  issues: EnvironmentValidationIssue[],
  setting: string,
  rule: string,
): void {
  issues.push({ setting, rule });
}

function readRequired(
  env: NodeJS.ProcessEnv,
  setting: string,
  issues: EnvironmentValidationIssue[],
): string | undefined {
  const value = env[setting];

  if (value === undefined) {
    addIssue(issues, setting, "is required");
    return undefined;
  }

  return value;
}

/**
 * Reads a non-empty string without trimming or normalizing it, so stored
 * values remain exactly what the operator supplied.
 *
 * Host, database, and user-name style settings additionally reject
 * whitespace-only values. Passwords and secret material only require at least
 * one character because spaces can be meaningful in those values.
 */
function readNonEmpty(
  env: NodeJS.ProcessEnv,
  setting: string,
  issues: EnvironmentValidationIssue[],
  rejectWhitespaceOnly = false,
): string | undefined {
  const value = readRequired(env, setting, issues);

  if (value === undefined) {
    return undefined;
  }

  const isEmpty = rejectWhitespaceOnly
    ? value.trim().length === 0
    : value.length === 0;

  if (isEmpty) {
    addIssue(issues, setting, "must be a non-empty string");
    return undefined;
  }

  return value;
}

function readPort(
  env: NodeJS.ProcessEnv,
  setting: string,
  issues: EnvironmentValidationIssue[],
): number | undefined {
  return readPositiveInteger(env, setting, issues, undefined, MAX_TCP_PORT);
}

/**
 * Parses a positive integer from its canonical decimal representation.
 * Defaults are returned only when the variable is absent. A supplied empty or
 * malformed value is invalid and never falls back to a default.
 */
function readPositiveInteger(
  env: NodeJS.ProcessEnv,
  setting: string,
  issues: EnvironmentValidationIssue[],
  defaultValue?: number,
  maximum?: number,
): number | undefined {
  const value = env[setting];

  if (value === undefined) {
    if (defaultValue !== undefined) {
      return defaultValue;
    }

    addIssue(issues, setting, "is required");
    return undefined;
  }

  if (!POSITIVE_DECIMAL_INTEGER.test(value)) {
    addIssue(
      issues,
      setting,
      "must be a positive integer in canonical decimal notation",
    );
    return undefined;
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed)) {
    addIssue(issues, setting, "must be a safe integer");
    return undefined;
  }

  if (maximum !== undefined && parsed > maximum) {
    addIssue(
      issues,
      setting,
      `must be an integer from 1 through ${maximum}`,
    );
    return undefined;
  }

  return parsed;
}

function parseNodeEnvironment(
  value: string,
  issues: EnvironmentValidationIssue[],
): NodeEnvironment | undefined {
  if ((NODE_ENVIRONMENTS as readonly string[]).includes(value)) {
    return value as NodeEnvironment;
  }

  addIssue(
    issues,
    "NODE_ENV",
    "must be one of development, test, production",
  );
  return undefined;
}

function parseCookieSecure(
  env: NodeJS.ProcessEnv,
  nodeEnv: NodeEnvironment | undefined,
  issues: EnvironmentValidationIssue[],
): boolean | undefined {
  const value = readRequired(env, "COOKIE_SECURE", issues);

  if (value === undefined) {
    return undefined;
  }

  if (value === "true") {
    return true;
  }

  if (value === "false") {
    if (nodeEnv === "production") {
      addIssue(
        issues,
        "COOKIE_SECURE",
        "must be true when NODE_ENV=production",
      );
      return undefined;
    }

    return false;
  }

  addIssue(issues, "COOKIE_SECURE", "must be the literal true or false");
  return undefined;
}

function validateSessionSecret(
  env: NodeJS.ProcessEnv,
  nodeEnv: NodeEnvironment | undefined,
  issues: EnvironmentValidationIssue[],
): string | undefined {
  const secret = readNonEmpty(env, "SESSION_SECRET", issues);

  if (secret === undefined) {
    return undefined;
  }

  if (
    nodeEnv === "production" &&
    Buffer.byteLength(secret, "utf8") < MIN_PRODUCTION_SESSION_SECRET_BYTES
  ) {
    addIssue(
      issues,
      "SESSION_SECRET",
      `must contain at least ${MIN_PRODUCTION_SESSION_SECRET_BYTES} UTF-8 bytes when NODE_ENV=production`,
    );
    return undefined;
  }

  return secret;
}

function freezeConfig(config: AppConfig): AppConfig {
  Object.freeze(config.database);
  Object.freeze(config.session);
  Object.freeze(config.loginRateLimit);
  return Object.freeze(config);
}

/**
 * Validates the complete environment before request handling.
 *
 * Missing required values, invalid supplied values, and unsafe production
 * settings throw an EnvironmentValidationError containing only setting names
 * and rules. The returned AppConfig and its nested objects are frozen.
 */
export function validateEnvironment(env: NodeJS.ProcessEnv): AppConfig {
  const issues: EnvironmentValidationIssue[] = [];

  const nodeEnvValue = readRequired(env, "NODE_ENV", issues);
  const nodeEnv =
    nodeEnvValue === undefined
      ? undefined
      : parseNodeEnvironment(nodeEnvValue, issues);

  const port = readPort(env, "PORT", issues);

  const database = {
    host: readNonEmpty(env, "DB_HOST", issues, true),
    port: readPort(env, "DB_PORT", issues),
    username: readNonEmpty(env, "DB_USERNAME", issues, true),
    password: readNonEmpty(env, "DB_PASSWORD", issues),
    database: readNonEmpty(env, "DB_NAME", issues, true),
  };

  const session = {
    secret: validateSessionSecret(env, nodeEnv, issues),
    idleTimeoutSeconds: readPositiveInteger(
      env,
      "SESSION_IDLE_TIMEOUT_SECONDS",
      issues,
      DEFAULT_SESSION_IDLE_TIMEOUT_SECONDS,
    ),
    absoluteTimeoutSeconds: readPositiveInteger(
      env,
      "SESSION_ABSOLUTE_TIMEOUT_SECONDS",
      issues,
      DEFAULT_SESSION_ABSOLUTE_TIMEOUT_SECONDS,
    ),
    cookieSecure: parseCookieSecure(env, nodeEnv, issues),
  };

  const loginRateLimit = {
    accountIpMaxFailures: readPositiveInteger(
      env,
      "LOGIN_ACCOUNT_IP_MAX_FAILURES",
      issues,
      DEFAULT_LOGIN_ACCOUNT_IP_MAX_FAILURES,
    ),
    ipMaxFailures: readPositiveInteger(
      env,
      "LOGIN_IP_MAX_FAILURES",
      issues,
      DEFAULT_LOGIN_IP_MAX_FAILURES,
    ),
    windowSeconds: readPositiveInteger(
      env,
      "LOGIN_RATE_LIMIT_WINDOW_SECONDS",
      issues,
      DEFAULT_LOGIN_RATE_LIMIT_WINDOW_SECONDS,
    ),
  };

  if (issues.length > 0) {
    throw new EnvironmentValidationError(issues);
  }

  // All values have been validated and defaulted at this point. The casts
  // below only narrow the helper return types; missing values produced issues
  // above and therefore cannot reach this object.
  return freezeConfig({
    nodeEnv: nodeEnv as NodeEnvironment,
    port: port as number,
    database: {
      host: database.host as string,
      port: database.port as number,
      username: database.username as string,
      password: database.password as string,
      database: database.database as string,
    },
    session: {
      secret: session.secret as string,
      idleTimeoutSeconds: session.idleTimeoutSeconds as number,
      absoluteTimeoutSeconds: session.absoluteTimeoutSeconds as number,
      cookieSecure: session.cookieSecure as boolean,
    },
    loginRateLimit: {
      accountIpMaxFailures: loginRateLimit.accountIpMaxFailures as number,
      ipMaxFailures: loginRateLimit.ipMaxFailures as number,
      windowSeconds: loginRateLimit.windowSeconds as number,
    },
  });
}

/**
 * Derives the 32-byte Session_Token_Lookup_Key from a validated session
 * secret with HKDF-SHA256.
 *
 * HKDF parameters are fixed:
 * - IKM: UTF-8 bytes of the validated SESSION_SECRET
 * - salt: empty, so RFC 5869's zero-filled salt is used
 * - info: the fixed application/context label
 * - output: 32 bytes
 *
 * Only this derived key may be supplied to session-token lookup hashing.
 */
export function deriveSessionTokenLookupKey(
  validatedSessionSecret: string,
): SessionTokenLookupKey {
  if (
    typeof validatedSessionSecret !== "string" ||
    validatedSessionSecret.length === 0
  ) {
    throw new TypeError(
      "A validated non-empty session secret is required to derive the session token lookup key.",
    );
  }

  const derived = hkdfSync(
    "sha256",
    Buffer.from(validatedSessionSecret, "utf8"),
    Buffer.alloc(0),
    Buffer.from(SESSION_TOKEN_LOOKUP_CONTEXT_LABEL, "utf8"),
    SESSION_TOKEN_LOOKUP_KEY_BYTES,
  );

  return Buffer.from(derived);
}

/**
 * Validates the environment and derives the session-token lookup key in one
 * step. The raw secret is consumed only by the derivation for session code;
 * callers must pass only `sessionTokenLookupKey` to SessionService.
 */
export function loadValidatedEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): ValidatedEnvironment {
  const config = validateEnvironment(env);
  const sessionTokenLookupKey = deriveSessionTokenLookupKey(
    config.session.secret,
  );

  return Object.freeze({
    config,
    sessionTokenLookupKey,
  });
}