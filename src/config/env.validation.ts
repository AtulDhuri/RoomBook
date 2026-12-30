import { hkdfSync } from "node:crypto";
import { existsSync } from "node:fs";
import { isIP } from "node:net";

import {
  AppConfig,
  DatabaseSslMode,
  HttpConfig,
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

/** Current client trial term. Operators can extend it with TRIAL_EXPIRES_AT. */
export const DEFAULT_PRODUCTION_TRIAL_EXPIRES_AT =
  "2027-01-30T23:59:59+05:30";
export const TRIAL_WARNING_DAYS = 7;
const TRIAL_WARNING_MILLISECONDS =
  TRIAL_WARNING_DAYS * 24 * 60 * 60 * 1000;
const ISO_TIMESTAMP_WITH_ZONE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?(?:Z|[+-]\d{2}:\d{2})$/;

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

function parseTrial(
  env: NodeJS.ProcessEnv,
  nodeEnv: NodeEnvironment | undefined,
  issues: EnvironmentValidationIssue[],
): AppConfig["trial"] {
  const supplied = env.TRIAL_EXPIRES_AT;
  const value =
    supplied === undefined && nodeEnv === "production"
      ? DEFAULT_PRODUCTION_TRIAL_EXPIRES_AT
      : supplied;

  if (value === undefined) {
    return undefined;
  }

  if (!ISO_TIMESTAMP_WITH_ZONE.test(value)) {
    addIssue(
      issues,
      "TRIAL_EXPIRES_AT",
      "must be an ISO 8601 timestamp with an explicit time zone",
    );
    return undefined;
  }

  const expiresAtMs = Date.parse(value);
  if (!Number.isFinite(expiresAtMs)) {
    addIssue(issues, "TRIAL_EXPIRES_AT", "must be a real date and time");
    return undefined;
  }

  return Object.freeze({
    expiresAtMs,
    warningStartsAtMs: expiresAtMs - TRIAL_WARNING_MILLISECONDS,
  });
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

const SSL_MODES: readonly DatabaseSslMode[] = [
  "disabled",
  "required",
  "verify_ca",
  "verify_identity",
];
const PROXY_NAMES = ["loopback", "linklocal", "uniquelocal"];
const MIN_PRODUCTION_DB_PASSWORD_LENGTH = 16;
const MAX_PRODUCTION_SESSION_SECONDS = 86_400;
const PLACEHOLDER = /REPLACE_|CHANGE_?ME/i;

function readOptional(
  env: NodeJS.ProcessEnv,
  setting: string,
): string | undefined {
  const value = env[setting]?.trim();
  return value === undefined || value === "" ? undefined : value;
}

function readFilePath(
  env: NodeJS.ProcessEnv,
  setting: string,
  issues: EnvironmentValidationIssue[],
): string | undefined {
  const path = readOptional(env, setting);
  if (path !== undefined && !existsSync(path)) {
    addIssue(issues, setting, "must name an existing file");
  }
  return path;
}

function isLoopbackHost(host: string): boolean {
  return host === "localhost" || host === "::1" || /^127\./.test(host);
}

function parseSslMode(
  env: NodeJS.ProcessEnv,
  issues: EnvironmentValidationIssue[],
): DatabaseSslMode {
  const value = readOptional(env, "DB_SSL_MODE") ?? "disabled";
  if (!(SSL_MODES as readonly string[]).includes(value)) {
    addIssue(issues, "DB_SSL_MODE", `must be one of ${SSL_MODES.join(", ")}`);
    return "disabled";
  }
  return value as DatabaseSslMode;
}

function isProxyEntry(entry: string): boolean {
  if (PROXY_NAMES.includes(entry)) {
    return true;
  }
  const [address, prefix, extra] = entry.split("/");
  const family = isIP(address);
  if (family === 0 || extra !== undefined) {
    return false;
  }
  // A /0 range would trust every client's forwarded headers.
  return (
    prefix === undefined ||
    (/^[1-9][0-9]*$/.test(prefix) && Number(prefix) <= (family === 4 ? 32 : 128))
  );
}

function parseHttp(
  env: NodeJS.ProcessEnv,
  production: boolean,
  issues: EnvironmentValidationIssue[],
): HttpConfig {
  const trustProxy = (readOptional(env, "TRUST_PROXY") ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
  if (!trustProxy.every(isProxyEntry)) {
    addIssue(
      issues,
      "TRUST_PROXY",
      "must list proxy IP addresses, CIDR ranges, or loopback/linklocal/uniquelocal",
    );
  }

  const tlsCertPath = readFilePath(env, "TLS_CERT_PATH", issues);
  const tlsKeyPath = readFilePath(env, "TLS_KEY_PATH", issues);
  if ((tlsCertPath === undefined) !== (tlsKeyPath === undefined)) {
    addIssue(issues, "TLS_CERT_PATH", "and TLS_KEY_PATH must be set together");
  }

  const publicOrigin = readOptional(env, "PUBLIC_ORIGIN");
  if (publicOrigin !== undefined) {
    let origin: string | undefined;
    try {
      origin = new URL(publicOrigin).origin;
    } catch {
      origin = undefined;
    }
    if (origin !== publicOrigin || !publicOrigin.startsWith("https://")) {
      addIssue(
        issues,
        "PUBLIC_ORIGIN",
        "must be an https:// origin without a path, such as https://bookings.example.com",
      );
    }
  } else if (production) {
    addIssue(issues, "PUBLIC_ORIGIN", "is required when NODE_ENV=production");
  }

  if (production && trustProxy.length === 0 && tlsCertPath === undefined) {
    addIssue(
      issues,
      "TRUST_PROXY",
      "is required in production unless TLS_CERT_PATH and TLS_KEY_PATH enable HTTPS here",
    );
  }

  // Behind a proxy on the same machine, the plain port stays private. A proxy
  // on another machine must be able to reach it.
  const localProxyOnly = trustProxy.every(
    (entry) => entry === "loopback" || isLoopbackHost(entry.split("/")[0]),
  );

  const mobileAccess = readOptional(env, "MOBILE_ACCESS_ENABLED") ?? "false";
  if (mobileAccess !== "true" && mobileAccess !== "false") {
    addIssue(issues, "MOBILE_ACCESS_ENABLED", "must be the literal true or false");
  }

  return Object.freeze({
    mobileAccessEnabled: mobileAccess === "true",
    host:
      readOptional(env, "LISTEN_HOST") ??
      (production && tlsCertPath === undefined && localProxyOnly
        ? "127.0.0.1"
        : undefined),
    trustProxy: Object.freeze(trustProxy),
    publicOrigin,
    tlsCertPath,
    tlsKeyPath,
  });
}

/** PEM text from a variable; literal \n sequences become line breaks. */
function readCertificate(
  env: NodeJS.ProcessEnv,
  setting: string,
  issues: EnvironmentValidationIssue[],
): string | undefined {
  const value = readOptional(env, setting)?.replace(/\\n/g, "\n");
  if (value !== undefined && !value.includes("-----BEGIN CERTIFICATE-----")) {
    addIssue(issues, setting, "must contain a PEM certificate");
  }
  return value;
}

/** Rules that apply only to a production deployment. */
function checkProductionSecrets(
  env: NodeJS.ProcessEnv,
  sslMode: DatabaseSslMode,
  issues: EnvironmentValidationIssue[],
): void {
  const username = env.DB_USERNAME?.trim().toLowerCase();
  if (username === "root") {
    addIssue(issues, "DB_USERNAME", "must not be root in production");
  }

  const password = env.DB_PASSWORD;
  if (
    password !== undefined &&
    (password.length < MIN_PRODUCTION_DB_PASSWORD_LENGTH ||
      PLACEHOLDER.test(password))
  ) {
    addIssue(
      issues,
      "DB_PASSWORD",
      `must be a generated value of at least ${MIN_PRODUCTION_DB_PASSWORD_LENGTH} characters in production`,
    );
  }

  const secret = env.SESSION_SECRET;
  if (
    secret !== undefined &&
    (PLACEHOLDER.test(secret) || new Set(secret).size < 10)
  ) {
    addIssue(issues, "SESSION_SECRET", "must be random key material in production");
  }

  const host = env.DB_HOST?.trim().toLowerCase() ?? "";
  if (sslMode === "disabled") {
    // The remote case is already reported for every environment.
    if (isLoopbackHost(host)) {
      addIssue(issues, "DB_SSL_MODE", "must not be disabled in production");
    }
  } else if (sslMode === "required" && !isLoopbackHost(host)) {
    addIssue(
      issues,
      "DB_SSL_MODE",
      "must be verify_ca or verify_identity for a database on another host",
    );
  }
}

function freezeConfig(config: AppConfig): AppConfig {
  Object.freeze(config.database);
  Object.freeze(config.databaseBackup);
  if (config.trial !== undefined) Object.freeze(config.trial);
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
  const trial = parseTrial(env, nodeEnv, issues);

  const database = {
    host: readNonEmpty(env, "DB_HOST", issues, true),
    port: readPort(env, "DB_PORT", issues),
    username: readNonEmpty(env, "DB_USERNAME", issues, true),
    password: readNonEmpty(env, "DB_PASSWORD", issues),
    database: readNonEmpty(env, "DB_NAME", issues, true),
  };
  const sslMode = parseSslMode(env, issues);
  const sslCaPath = readFilePath(env, "DB_SSL_CA", issues);
  const sslCaCert = readCertificate(env, "DB_SSL_CA_CERT", issues);
  if (sslCaPath !== undefined && sslCaCert !== undefined) {
    addIssue(issues, "DB_SSL_CA_CERT", "must not be set together with DB_SSL_CA");
  }
  if (sslMode === "verify_ca" && sslCaPath === undefined && sslCaCert === undefined) {
    addIssue(issues, "DB_SSL_CA", "or DB_SSL_CA_CERT is required when DB_SSL_MODE=verify_ca");
  }
  // A database on another host is never reached in clear text.
  const dbHost = env.DB_HOST?.trim().toLowerCase() ?? "";
  if (dbHost !== "" && sslMode === "disabled" && !isLoopbackHost(dbHost)) {
    addIssue(issues, "DB_SSL_MODE", "must not be disabled for a database on another host");
  }
  // The driver cannot check a certificate name against an IP address.
  if (sslMode === "verify_identity" && isIP(env.DB_HOST ?? "") !== 0) {
    addIssue(issues, "DB_HOST", "must be a host name when DB_SSL_MODE=verify_identity");
  }

  const suppliedBackupUser = env.BACKUP_DB_USER;
  const suppliedBackupPassword = env.BACKUP_DB_PASSWORD;
  if ((suppliedBackupUser === undefined) !== (suppliedBackupPassword === undefined)) {
    addIssue(issues, "BACKUP_DB_USER, BACKUP_DB_PASSWORD", "must be set together");
  }
  if (suppliedBackupUser !== undefined && suppliedBackupUser.trim().length === 0) {
    addIssue(issues, "BACKUP_DB_USER", "must be a non-empty string");
  }
  if (suppliedBackupPassword !== undefined && suppliedBackupPassword.length === 0) {
    addIssue(issues, "BACKUP_DB_PASSWORD", "must be a non-empty string");
  }
  const suppliedDumpPath = env.MYSQLDUMP_PATH;
  if (suppliedDumpPath !== undefined && suppliedDumpPath.trim().length === 0) {
    addIssue(issues, "MYSQLDUMP_PATH", "must be a non-empty executable path");
  }
  const databaseBackup = {
    username: suppliedBackupUser ?? database.username,
    password: suppliedBackupPassword ?? database.password,
    executablePath: suppliedDumpPath ?? (
      process.platform === "win32"
        ? "C:\\Program Files\\MySQL\\MySQL Server 8.0\\bin\\mysqldump.exe"
        : "mysqldump"
    ),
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

  const production = nodeEnv === "production";
  const http = parseHttp(env, production, issues);
  if (production) {
    checkProductionSecrets(env, sslMode, issues);
    if (
      suppliedBackupPassword !== undefined &&
      (suppliedBackupPassword.length < MIN_PRODUCTION_DB_PASSWORD_LENGTH ||
        PLACEHOLDER.test(suppliedBackupPassword))
    ) {
      addIssue(
        issues,
        "BACKUP_DB_PASSWORD",
        `must be a generated value of at least ${MIN_PRODUCTION_DB_PASSWORD_LENGTH} characters in production`,
      );
    }
    const { idleTimeoutSeconds: idle, absoluteTimeoutSeconds: absolute } = session;
    if (absolute !== undefined && absolute > MAX_PRODUCTION_SESSION_SECONDS) {
      addIssue(
        issues,
        "SESSION_ABSOLUTE_TIMEOUT_SECONDS",
        `must not exceed ${MAX_PRODUCTION_SESSION_SECONDS} in production`,
      );
    }
    if (idle !== undefined && absolute !== undefined && idle > absolute) {
      addIssue(
        issues,
        "SESSION_IDLE_TIMEOUT_SECONDS",
        "must not exceed SESSION_ABSOLUTE_TIMEOUT_SECONDS",
      );
    }
  }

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
      sslMode,
      sslCaPath,
      sslCaCert,
    },
    databaseBackup: {
      username: databaseBackup.username as string,
      password: databaseBackup.password as string,
      executablePath: databaseBackup.executablePath,
    },
    http,
    trial,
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