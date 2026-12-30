/**
 * Immutable application configuration contract for Phase 1.
 *
 * Values are read from the environment once, validated before the HTTP
 * listener starts, and then exposed through this typed object. The raw
 * SESSION_SECRET remains server-side key material only; session code receives
 * the separately derived SessionTokenLookupKey instead.
 */

export type NodeEnvironment = "development" | "test" | "production";

export type DatabaseSslMode =
  | "disabled"
  | "required"
  | "verify_ca"
  | "verify_identity";

/** How browsers reach the application. */
export interface HttpConfig {
  /** False (the default) shows phones a "Desktop Version Required" page. */
  readonly mobileAccessEnabled?: boolean;
  /** Listen address. Undefined listens on every interface. */
  readonly host?: string;
  /** Proxy addresses whose X-Forwarded-* headers are believed. */
  readonly trustProxy: readonly string[];
  /** Public https:// origin, used to redirect plain HTTP in production. */
  readonly publicOrigin?: string;
  readonly tlsCertPath?: string;
  readonly tlsKeyPath?: string;
}

export interface AppConfig {
  readonly nodeEnv: NodeEnvironment;
  readonly port: number;
  readonly database: {
    readonly host: string;
    readonly port: number;
    readonly username: string;
    readonly password: string;
    readonly database: string;
    readonly sslMode?: DatabaseSslMode;
    /** Path of the certificate authority that signed the server certificate. */
    readonly sslCaPath?: string;
    /** The same certificate as PEM text, for hosts that only offer variables. */
    readonly sslCaCert?: string;
  };
  readonly databaseBackup: {
    /** Dedicated read-only backup credentials may override the app account. */
    readonly username: string;
    readonly password: string;
    readonly executablePath: string;
  };
  readonly http?: HttpConfig;
  /** Optional outside production; production defaults to the current trial term. */
  readonly trial?: {
    readonly expiresAtMs: number;
    readonly warningStartsAtMs: number;
  };
  readonly session: {
    readonly secret: string;
    readonly idleTimeoutSeconds: number;
    readonly absoluteTimeoutSeconds: number;
    readonly cookieSecure: boolean;
  };
  readonly loginRateLimit: {
    readonly accountIpMaxFailures: number;
    readonly ipMaxFailures: number;
    readonly windowSeconds: number;
  };
}

/**
 * Fixed HKDF context label for session-token lookup key derivation.
 *
 * The label is used as HKDF `info`, which binds the derived key to this
 * application and purpose without exposing the source secret.
 */
export const SESSION_TOKEN_LOOKUP_CONTEXT_LABEL =
  "room-booking-system/session-token-lookup/v1";

/** Required length of the Session_Token_Lookup_Key in bytes. */
export const SESSION_TOKEN_LOOKUP_KEY_BYTES = 32;

/**
 * Process-memory key material for HMAC-SHA256 session-token lookup hashes.
 *
 * This is derived from the validated SESSION_SECRET with HKDF-SHA256. It is
 * never persisted, logged, or passed to session storage as the raw secret.
 */
export type SessionTokenLookupKey = Buffer;

/**
 * Complete validated startup material. Consumers that only need session-token
 * lookup hashing must receive `sessionTokenLookupKey` alone.
 */
export interface ValidatedEnvironment {
  readonly config: AppConfig;
  readonly sessionTokenLookupKey: SessionTokenLookupKey;
}