/**
 * Immutable application configuration contract for Phase 1.
 *
 * Values are read from the environment once, validated before the HTTP
 * listener starts, and then exposed through this typed object. The raw
 * SESSION_SECRET remains server-side key material only; session code receives
 * the separately derived SessionTokenLookupKey instead.
 */

export type NodeEnvironment = "development" | "test" | "production";

export interface AppConfig {
  readonly nodeEnv: NodeEnvironment;
  readonly port: number;
  readonly database: {
    readonly host: string;
    readonly port: number;
    readonly username: string;
    readonly password: string;
    readonly database: string;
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