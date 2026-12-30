/**
 * Nest dependency-injection token for the immutable validated AppConfig.
 *
 * The value includes server-side configuration such as database credentials
 * and the validated session secret. Consumers must still follow the
 * configuration boundary: session-token code receives only the derived key
 * below, never the raw SESSION_SECRET.
 */
export const APP_CONFIG = "APP_CONFIG";

/**
 * Nest dependency-injection token for the derived 32-byte
 * Session_Token_Lookup_Key.
 *
 * The key is derived from SESSION_SECRET with HKDF-SHA256 during startup.
 * SessionService must inject this token alone and must not read or directly
 * use the raw session secret.
 */
export const SESSION_TOKEN_LOOKUP_KEY = "SESSION_TOKEN_LOOKUP_KEY";
