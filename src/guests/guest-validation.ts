/** Shared Guest field validation used by the DTO and service boundaries. */

import { isPhoneNumber } from "../common/phone";

export const GUEST_FULL_NAME_MIN_CHARACTERS = 1;
export const GUEST_FULL_NAME_MAX_CHARACTERS = 120;
export const GUEST_PHONE_MAX_CHARACTERS = 30;
export const GUEST_EMAIL_MAX_CHARACTERS = 254;
export const GUEST_ADDRESS_MAX_CHARACTERS = 500;
export const GUEST_IDENTITY_REFERENCE_MAX_CHARACTERS = 120;
export const GUEST_SEARCH_MAX_CHARACTERS = 254;

export const GUEST_STATUSES = ["active", "deactivated"] as const;
export type GuestStatus = (typeof GUEST_STATUSES)[number];

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Single HTML5-style email address. Whitespace, separators, and extra `@`
// characters are rejected so a supplied value cannot be a list of addresses.
const EMAIL_PATTERN = new RegExp(
  String.raw`^[a-zA-Z0-9.!#$%&'*+/=?^_\`{|}~-]+@[a-zA-Z0-9]` +
    String.raw`(?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?` +
    String.raw`(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$`,
);

function codePointLength(value: string): number {
  return [...value].length;
}

function hasControlCharacters(value: string): boolean {
  return CONTROL_CHARACTERS.test(value);
}

export function normalizeGuestFullName(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function isGuestFullNameValid(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }

  const length = codePointLength(value);
  return (
    length >= GUEST_FULL_NAME_MIN_CHARACTERS && length <= GUEST_FULL_NAME_MAX_CHARACTERS && !hasControlCharacters(value)
  );
}

/**
 * Optional text is valid when omitted, null, blank, or a trimmed string
 * within the supplied limit that contains no control characters.
 */
export function isGuestOptionalTextValid(value: unknown, maxCharacters: number): boolean {
  if (value === undefined || value === null) {
    return true;
  }

  if (typeof value !== "string") {
    return false;
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return true;
  }

  return codePointLength(trimmed) <= maxCharacters && !hasControlCharacters(trimmed);
}

/** Blank is allowed; anything else must be a 10 to 12 digit number. */
export function isGuestPhoneValid(value: unknown): boolean {
  if (!isGuestOptionalTextValid(value, GUEST_PHONE_MAX_CHARACTERS)) {
    return false;
  }
  return typeof value !== "string" || !value.trim() || isPhoneNumber(value);
}

export function isGuestEmailValid(value: unknown): boolean {
  if (value === undefined || value === null) {
    return true;
  }

  if (typeof value !== "string") {
    return false;
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return true;
  }

  return (
    codePointLength(trimmed) <= GUEST_EMAIL_MAX_CHARACTERS &&
    !hasControlCharacters(trimmed) &&
    EMAIL_PATTERN.test(trimmed)
  );
}

/** Returns null for an omitted, blank, or non-string optional value. */
export function normalizeGuestOptionalText(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function isGuestSearchValid(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }

  return codePointLength(value) <= GUEST_SEARCH_MAX_CHARACTERS && !hasControlCharacters(value);
}

export function isGuestStatus(value: unknown): value is GuestStatus {
  return value === "active" || value === "deactivated";
}

export function isGuestUuid(value: unknown): value is string {
  return typeof value === "string" && CANONICAL_UUID.test(value);
}
