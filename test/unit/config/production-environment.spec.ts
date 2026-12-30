import { loadValidatedEnvironment, validateEnvironment } from "../../../src/config/env.validation";
import { createDataSourceOptions } from "../../../src/database/data-source";
import { migrationEnvironment } from "../../../src/database/migration-environment";

const production: NodeJS.ProcessEnv = {
  NODE_ENV: "production",
  PORT: "3000",
  DB_HOST: "127.0.0.1",
  DB_PORT: "3306",
  DB_NAME: "rooms",
  DB_USERNAME: "room_booking_app",
  DB_PASSWORD: "Zr8-qkPw2LmN7tVxB4sD",
  DB_SSL_MODE: "required",
  SESSION_SECRET: "k3J9fQ2mXv7Lp0Zr8Tn5Wb1Yc6Hd4Sg-a_EoUiAq",
  COOKIE_SECURE: "true",
  PUBLIC_ORIGIN: "https://bookings.example.com",
  TRUST_PROXY: "loopback",
};

const rejected = (changes: NodeJS.ProcessEnv): string => {
  try {
    validateEnvironment({ ...production, ...changes });
  } catch (error) {
    return (error as Error).message;
  }
  return "accepted";
};

describe("production configuration", () => {
  it("accepts a complete configuration and listens privately behind a proxy", () => {
    const config = validateEnvironment(production);
    expect(config.http).toMatchObject({ host: "127.0.0.1", trustProxy: ["loopback"] });
  });

  it.each(["DB_PASSWORD", "DB_USERNAME", "SESSION_SECRET", "DB_HOST", "COOKIE_SECURE", "PUBLIC_ORIGIN"])(
    "refuses to start without %s",
    (setting) => {
      expect(rejected({ [setting]: undefined })).toContain(setting);
    },
  );

  it.each<[string, NodeJS.ProcessEnv]>([
    ["DB_USERNAME", { DB_USERNAME: "root" }],
    ["DB_PASSWORD", { DB_PASSWORD: "short-password" }],
    ["DB_PASSWORD", { DB_PASSWORD: "REPLACE_WITH_DATABASE_PASSWORD" }],
    ["SESSION_SECRET", { SESSION_SECRET: "a".repeat(64) }],
    ["SESSION_SECRET", { SESSION_SECRET: "REPLACE_WITH_AT_LEAST_32_RANDOM_BYTES" }],
    ["COOKIE_SECURE", { COOKIE_SECURE: "false" }],
    ["DB_SSL_MODE", { DB_SSL_MODE: undefined }],
    ["DB_SSL_MODE", { DB_HOST: "db.internal" }],
    ["DB_SSL_CA", { DB_SSL_MODE: "verify_ca" }],
    ["DB_HOST", { DB_SSL_MODE: "verify_identity" }],
    ["PUBLIC_ORIGIN", { PUBLIC_ORIGIN: "http://bookings.example.com" }],
    ["TRUST_PROXY", { TRUST_PROXY: undefined }],
    ["TRUST_PROXY", { TRUST_PROXY: "true" }],
    ["TRUST_PROXY", { TRUST_PROXY: "1" }],
    ["TRUST_PROXY", { TRUST_PROXY: "0.0.0.0/0" }],
    ["SESSION_ABSOLUTE_TIMEOUT_SECONDS", { SESSION_ABSOLUTE_TIMEOUT_SECONDS: "604800" }],
    [
      "SESSION_IDLE_TIMEOUT_SECONDS",
      { SESSION_IDLE_TIMEOUT_SECONDS: "7200", SESSION_ABSOLUTE_TIMEOUT_SECONDS: "3600" },
    ],
  ])("rejects an unsafe %s (%o)", (setting, changes) => {
    expect(rejected(changes)).toContain(setting);
  });

  it("never puts supplied values in the message", () => {
    const message = rejected({ DB_PASSWORD: "leak-me-please", SESSION_SECRET: "also-leak-me" });
    expect(message).not.toMatch(/leak/);
  });

  it("requires certificate verification for a database on another host", () => {
    expect(rejected({ DB_HOST: "db.internal", DB_SSL_MODE: "verify_identity" })).toBe("accepted");
    const options = createDataSourceOptions(
      loadValidatedEnvironment({ ...production, DB_HOST: "db.internal", DB_SSL_MODE: "verify_identity" }).config,
    ) as { ssl?: unknown };
    expect(options.ssl).toEqual({ rejectUnauthorized: true, verifyIdentity: true });
  });

  it.each(["development", "test", "production"])("never allows clear text to a remote database in %s", (NODE_ENV) => {
    expect(rejected({ NODE_ENV, DB_HOST: "10.0.0.5", DB_SSL_MODE: "disabled" })).toContain("DB_SSL_MODE");
  });

  it("takes the certificate authority from a variable as well as a file", () => {
    const pem = "-----BEGIN CERTIFICATE-----\\nAAAA\\n-----END CERTIFICATE-----";
    const config = validateEnvironment({
      ...production,
      DB_HOST: "db.internal",
      DB_SSL_MODE: "verify_ca",
      DB_SSL_CA_CERT: pem,
    });
    expect(config.database.sslCaCert).toBe("-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----");
    expect(rejected({ DB_SSL_CA_CERT: "nonsense" })).toContain("DB_SSL_CA_CERT");
    expect(rejected({ DB_SSL_CA_CERT: pem, DB_SSL_CA: __filename })).toContain("DB_SSL_CA_CERT");
  });

  it.each<[string, string | undefined]>([
    ["loopback", "127.0.0.1"],
    ["127.0.0.1", "127.0.0.1"],
    ["10.1.0.0/16", undefined],
    ["loopback,uniquelocal", undefined],
  ])("with TRUST_PROXY=%s listens on %s", (TRUST_PROXY, host) => {
    expect(validateEnvironment({ ...production, TRUST_PROXY }).http?.host).toBe(host);
  });

  it("leaves development behaviour unchanged", () => {
    const config = validateEnvironment({
      ...production,
      NODE_ENV: "development",
      DB_USERNAME: "root",
      DB_PASSWORD: "x",
      DB_SSL_MODE: undefined,
      COOKIE_SECURE: "false",
      PUBLIC_ORIGIN: undefined,
      TRUST_PROXY: undefined,
    });
    expect(config.http).toMatchObject({ host: undefined, trustProxy: [] });
    expect(config.database.sslMode).toBe("disabled");
  });
});

describe("migration account", () => {
  it("uses the migration credentials in place of the application's", () => {
    const env = migrationEnvironment({ ...production, DB_MIGRATION_USERNAME: "m", DB_MIGRATION_PASSWORD: "p" });
    expect([env.DB_USERNAME, env.DB_PASSWORD]).toEqual(["m", "p"]);
  });

  it("refuses to migrate production with the application account", () => {
    expect(() => migrationEnvironment(production)).toThrow(/DB_MIGRATION_USERNAME/);
  });
});
