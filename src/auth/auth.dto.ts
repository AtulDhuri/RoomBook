import { BadRequestException } from "@nestjs/common";

import {
  PASSWORD_MAX_CODE_POINTS,
  PASSWORD_MIN_CODE_POINTS,
  isNewPasswordAllowed,
} from "./password.service";
import {
  STAFF_LOGIN_MAX_CHARACTERS,
  STAFF_LOGIN_MIN_CHARACTERS,
  isStaffLoginDisplayValid,
  isStaffLoginIdentifierValid,
  normalizeStaffLoginIdentifier,
} from "../staff/staff-account-validation";

/** Validation issue shape consumed by the common safe-error renderer. */
export interface AuthRequestIssue {
  readonly field: string;
  readonly rule: string;
}

/** HTTP 400 for malformed login/password-change form input. */
export class AuthRequestValidationError extends BadRequestException {
  readonly code = "AUTH_REQUEST_INVALID";
  readonly issues: readonly AuthRequestIssue[];

  constructor(issues: readonly AuthRequestIssue[]) {
    const fieldErrors = issues.map((issue) => ({
      field: issue.field,
      message: issue.rule,
    }));

    super({
      statusCode: 400,
      error: "Bad Request",
      code: "AUTH_REQUEST_INVALID",
      message: "Check the highlighted fields and try again.",
      fieldErrors,
      issues,
    });

    this.name = "AuthRequestValidationError";
    this.issues = Object.freeze([...issues]);
  }
}

/** Login-specific validation failure (still an HTTP 400). */
export class LoginRequestValidationError extends AuthRequestValidationError {
  constructor(issues: readonly AuthRequestIssue[]) {
    super(issues);
    this.name = "LoginRequestValidationError";
  }
}

/** Password-change validation failure (still an HTTP 400). */
export class PasswordChangeRequestValidationError extends AuthRequestValidationError {
  constructor(issues: readonly AuthRequestIssue[]) {
    super(issues);
    this.name = "PasswordChangeRequestValidationError";
  }
}

export interface LoginDto {
  readonly loginIdentifier: string;
  readonly password: string;
}

export interface PasswordChangeDto {
  readonly currentPassword: string;
  readonly newPassword: string;
}

const LOGIN_IDENTIFIER_RULE =
  `Enter ${STAFF_LOGIN_MIN_CHARACTERS} to ${STAFF_LOGIN_MAX_CHARACTERS} characters using letters, numbers, ., _, -, @, or +.`;
const LOGIN_PASSWORD_RULE = "Enter your password.";
const CURRENT_PASSWORD_RULE = "Enter your current password.";
const NEW_PASSWORD_RULE =
  `Enter ${PASSWORD_MIN_CODE_POINTS} to ${PASSWORD_MAX_CODE_POINTS} characters. Do not use a common password.`;
const CONFIRM_PASSWORD_RULE = "Enter the same new password in both fields.";
const UNKNOWN_FIELD_RULE =
  "Remove fields that are not part of this form and try again.";
const FORM_RULE = "Submit the form again.";

/**
 * Login inputs are intentionally limited to the credentials and the
 * body-only CSRF field. The password policy applies to new passwords, not to
 * a submitted credential, so any non-empty bounded value reaches the
 * generic invalid-credentials path.
 */
export const LOGIN_FORM_FIELDS = Object.freeze([
  "_csrf",
  "loginIdentifier",
  "password",
] as const);

export const PASSWORD_CHANGE_FORM_FIELDS = Object.freeze([
  "_csrf",
  "currentPassword",
  "newPassword",
  "confirmPassword",
] as const);

/** Logout has no input beyond the body-only CSRF field. */
export const LOGOUT_FORM_FIELDS = Object.freeze(["_csrf"] as const);

const LOGIN_FIELD_SET: ReadonlySet<string> = new Set(LOGIN_FORM_FIELDS);
const PASSWORD_CHANGE_FIELD_SET: ReadonlySet<string> = new Set(
  PASSWORD_CHANGE_FORM_FIELDS,
);
const LOGOUT_FIELD_SET: ReadonlySet<string> = new Set(LOGOUT_FORM_FIELDS);
const LOGIN_PASSWORD_MAX_CODE_POINTS = 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(source: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(source, key);
}

function rejectUnknownFields(
  source: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  issues: AuthRequestIssue[],
): void {
  let unknown = Object.getOwnPropertySymbols(source).length > 0;

  if (!unknown) {
    for (const key of Object.getOwnPropertyNames(source)) {
      if (!allowed.has(key)) {
        unknown = true;
        break;
      }
    }
  }

  if (unknown) {
    issues.push({ field: "form", rule: UNKNOWN_FIELD_RULE });
  }
}

function requireBody(body: unknown): Record<string, unknown> {
  if (!isRecord(body)) {
    throw new AuthRequestValidationError([
      { field: "form", rule: FORM_RULE },
    ]);
  }

  return body;
}

function readRequiredString(
  source: Record<string, unknown>,
  key: string,
  rule: string,
  issues: AuthRequestIssue[],
): string | undefined {
  if (!hasOwn(source, key)) {
    issues.push({ field: key, rule });
    return undefined;
  }

  const value = source[key];
  if (typeof value !== "string") {
    issues.push({ field: key, rule });
    return undefined;
  }

  return value;
}

function codePointLength(value: string): number {
  return Array.from(value).length;
}

/**
 * Parses the login form. Unknown fields fail closed, while malformed
 * credentials remain a validation error so they never reach authentication.
 */
export function parseLoginDto(body: unknown): LoginDto {
  const source = requireBody(body);
  const issues: AuthRequestIssue[] = [];
  rejectUnknownFields(source, LOGIN_FIELD_SET, issues);

  const rawLogin = readRequiredString(
    source,
    "loginIdentifier",
    LOGIN_IDENTIFIER_RULE,
    issues,
  );
  const rawPassword = readRequiredString(
    source,
    "password",
    LOGIN_PASSWORD_RULE,
    issues,
  );

  if (rawLogin !== undefined) {
    const trimmed = rawLogin.trim();
    const normalized = normalizeStaffLoginIdentifier(rawLogin);

    if (
      !isStaffLoginDisplayValid(trimmed) ||
      !isStaffLoginIdentifierValid(normalized)
    ) {
      issues.push({ field: "loginIdentifier", rule: LOGIN_IDENTIFIER_RULE });
    }
  }

  if (
    rawPassword !== undefined &&
    (rawPassword.length === 0 ||
      codePointLength(rawPassword) > LOGIN_PASSWORD_MAX_CODE_POINTS)
  ) {
    issues.push({ field: "password", rule: LOGIN_PASSWORD_RULE });
  }

  if (issues.length > 0) {
    throw new LoginRequestValidationError(issues);
  }

  return Object.freeze({
    loginIdentifier: rawLogin as string,
    password: rawPassword as string,
  });
}

/**
 * Parses the own-password change form. Passwords are never trimmed,
 * normalized, or returned in a validation error.
 */
export function parsePasswordChangeDto(body: unknown): PasswordChangeDto {
  const source = requireBody(body);
  const issues: AuthRequestIssue[] = [];
  rejectUnknownFields(source, PASSWORD_CHANGE_FIELD_SET, issues);

  const currentPassword = readRequiredString(
    source,
    "currentPassword",
    CURRENT_PASSWORD_RULE,
    issues,
  );
  const newPassword = readRequiredString(
    source,
    "newPassword",
    NEW_PASSWORD_RULE,
    issues,
  );

  if (currentPassword !== undefined && currentPassword.length === 0) {
    issues.push({ field: "currentPassword", rule: CURRENT_PASSWORD_RULE });
  }

  if (newPassword !== undefined && !isNewPasswordAllowed(newPassword)) {
    issues.push({ field: "newPassword", rule: NEW_PASSWORD_RULE });
  }

  if (hasOwn(source, "confirmPassword")) {
    const confirmation = source.confirmPassword;

    if (
      typeof confirmation !== "string" ||
      newPassword === undefined ||
      confirmation !== newPassword
    ) {
      issues.push({ field: "confirmPassword", rule: CONFIRM_PASSWORD_RULE });
    }
  }

  if (issues.length > 0) {
    throw new PasswordChangeRequestValidationError(issues);
  }

  return Object.freeze({
    currentPassword: currentPassword as string,
    newPassword: newPassword as string,
  });
}

/**
 * Parses the logout form. The CSRF value itself is validated by CsrfGuard
 * before this parser runs; only unexpected extra fields are rejected here.
 */
export function parseLogoutDto(body: unknown): void {
  const source = requireBody(body);
  const issues: AuthRequestIssue[] = [];
  rejectUnknownFields(source, LOGOUT_FIELD_SET, issues);

  if (issues.length > 0) {
    throw new AuthRequestValidationError(issues);
  }
}

/** Alias for callers that describe the DTOs as form payloads. */
export const parseLoginForm = parseLoginDto;
export const parsePasswordChangeForm = parsePasswordChangeDto;
export const parseLogoutForm = parseLogoutDto;
export const LOGIN_DTO_FIELDS = LOGIN_FORM_FIELDS;
export const PASSWORD_CHANGE_DTO_FIELDS = PASSWORD_CHANGE_FORM_FIELDS;
export const LOGOUT_DTO_FIELDS = LOGOUT_FORM_FIELDS;