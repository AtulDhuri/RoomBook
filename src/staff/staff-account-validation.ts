import { canonicalizeLoginIdentifier } from "../auth/login-rate-limit.service";

/**
 * Shared staff-account field policy used by the staff-account service and the
 * one-time Administrator bootstrap.
 *
 * Login identifiers are canonicalized exactly once through the same
 * NFKC/trim/ASCII-lowercase function used by login throttling, so an account
 * created here can always be found again during authentication.
 */

export const STAFF_LOGIN_MIN_CHARACTERS = 3;
export const STAFF_LOGIN_MAX_CHARACTERS = 254;
export const STAFF_DISPLAY_NAME_MAX_CHARACTERS = 120;

/**
 * Canonical login identifiers contain only ASCII letters, digits, and the
 * four permitted punctuation characters. The value has already been
 * lowercased, so uppercase letters are intentionally absent.
 */
const STAFF_LOGIN_ALLOWED_PATTERN = /^[a-z0-9._@+-]+$/;

/** Unicode control characters (general category Cc) are not display names. */
const UNICODE_CONTROL_CHARACTER_PATTERN = /\p{Cc}/u;

/**
 * Returns the canonical login identifier: Unicode NFKC, trimmed, and
 * locale-independent ASCII lowercase.
 *
 * The original spelling is not used for uniqueness. Callers that need the
 * presentation form should keep the trimmed original separately.
 */
export function normalizeStaffLoginIdentifier(value: string): string {
  return canonicalizeLoginIdentifier(value);
}

/**
 * Validates a canonical login identifier against the Phase 1 allowlist.
 *
 * Callers must pass the output of normalizeStaffLoginIdentifier so that
 * NFKC-compatible characters and ASCII case variants are evaluated in their
 * stored form.
 */
export function isStaffLoginIdentifierValid(normalized: string): boolean {
  if (
    typeof normalized !== "string" ||
    normalized.length < STAFF_LOGIN_MIN_CHARACTERS ||
    normalized.length > STAFF_LOGIN_MAX_CHARACTERS
  ) {
    return false;
  }

  return STAFF_LOGIN_ALLOWED_PATTERN.test(normalized);
}

/**
 * Returns the trimmed display name. No Unicode normalization is applied:
 * the presentation value retains the operator's spelling.
 */
export function normalizeStaffDisplayName(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Display names contain 1 through 120 non-control characters after trimming.
 * Length is counted in Unicode code points so astral characters count once.
 */
export function isStaffDisplayNameValid(trimmed: string): boolean {
  if (typeof trimmed !== "string" || trimmed.length === 0) {
    return false;
  }

  if (UNICODE_CONTROL_CHARACTER_PATTERN.test(trimmed)) {
    return false;
  }

  const length = Array.from(trimmed).length;
  return length >= 1 && length <= STAFF_DISPLAY_NAME_MAX_CHARACTERS;
}

/**
 * The retained presentation form of a login identifier is stored in a
 * VARCHAR(254) column, so the trimmed original must fit as well.
 */
export function isStaffLoginDisplayValid(trimmedOriginal: string): boolean {
  if (typeof trimmedOriginal !== "string" || trimmedOriginal.length === 0) {
    return false;
  }

  if (UNICODE_CONTROL_CHARACTER_PATTERN.test(trimmedOriginal)) {
    return false;
  }

  return Array.from(trimmedOriginal).length <= STAFF_LOGIN_MAX_CHARACTERS;
}
