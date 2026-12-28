/** Shared Guest_Preference validation used by DTO and service boundaries. */

export const GUEST_PREFERENCE_CATEGORIES = [
  "general",
  "dietary",
  "room",
  "other",
] as const;

export type GuestPreferenceCategory =
  (typeof GUEST_PREFERENCE_CATEGORIES)[number];

/** Enum-style aliases for callers that prefer named category members. */
export const GuestPreferenceCategory = Object.freeze({
  General: "general",
  Dietary: "dietary",
  Room: "room",
  Other: "other",
} as const);

export const GUEST_PREFERENCE_DETAILS_MIN_CHARACTERS = 1;
export const GUEST_PREFERENCE_DETAILS_MAX_CHARACTERS = 1000;

const CANONICAL_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function codePointLength(value: string): number {
  return [...value].length;
}

function hasDisallowedControlCharacters(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    const isC0Control = codePoint <= 0x1f;
    const isC1Control = codePoint >= 0x7f && codePoint <= 0x9f;

    // LF is retained for multiline preferences; all other control
    // characters are rejected.
    if ((isC0Control && codePoint !== 0x0a) || isC1Control) {
      return true;
    }
  }

  return false;
}

export function isGuestPreferenceCategory(
  value: unknown,
): value is GuestPreferenceCategory {
  return (
    typeof value === "string" &&
    (GUEST_PREFERENCE_CATEGORIES as readonly string[]).includes(value)
  );
}

/**
 * Trims surrounding whitespace and normalizes multiline input to LF before
 * length and control-character validation.
 */
export function normalizeGuestPreferenceDetails(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }

  return value.replace(/\r\n?/g, "\n").trim();
}

export function isGuestPreferenceDetailsValid(
  value: unknown,
): value is string {
  const normalized = normalizeGuestPreferenceDetails(value);
  if (normalized.length === 0) {
    return false;
  }

  const length = codePointLength(normalized);

  return (
    length >= GUEST_PREFERENCE_DETAILS_MIN_CHARACTERS &&
    length <= GUEST_PREFERENCE_DETAILS_MAX_CHARACTERS &&
    !hasDisallowedControlCharacters(normalized)
  );
}

export function isGuestPreferenceUuid(value: unknown): value is string {
  return typeof value === "string" && CANONICAL_UUID.test(value);
}