import { BadRequestException } from "@nestjs/common";

import {
  GUEST_ADDRESS_MAX_CHARACTERS,
  GUEST_EMAIL_MAX_CHARACTERS,
  GUEST_FULL_NAME_MAX_CHARACTERS,
  GUEST_FULL_NAME_MIN_CHARACTERS,
  GUEST_IDENTITY_REFERENCE_MAX_CHARACTERS,
  GUEST_PHONE_MAX_CHARACTERS,
  GUEST_STATUSES,
  isGuestPhoneValid,
  GuestStatus,
  isGuestEmailValid,
  isGuestFullNameValid,
  isGuestOptionalTextValid,
  isGuestStatus,
  isGuestUuid,
  normalizeGuestFullName,
  normalizeGuestOptionalText,
} from "./guest-validation";

export interface GuestRequestIssue {
  readonly field: string;
  readonly rule: string;
}

/** HTTP 400 for malformed Guest form input. */
export class GuestRequestValidationError extends BadRequestException {
  readonly code = "GUEST_INVALID";
  readonly issues: readonly GuestRequestIssue[];

  constructor(issues: readonly GuestRequestIssue[]) {
    const fieldErrors = issues.map((issue) => ({
      field: issue.field,
      message: issue.rule,
    }));

    super({
      statusCode: 400,
      error: "Bad Request",
      code: "GUEST_INVALID",
      message: "Check the highlighted fields and try again.",
      fieldErrors,
      issues,
    });

    this.name = "GuestRequestValidationError";
    this.issues = Object.freeze([...issues]);
  }
}

export interface CreateGuestDto {
  readonly fullName: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly address: string | null;
  readonly identityReference: string | null;
}

export interface UpdateGuestDto {
  readonly fullName?: string;
  readonly phone?: string | null;
  readonly email?: string | null;
  readonly address?: string | null;
  readonly identityReference?: string | null;
}

export interface GuestStatusDto {
  readonly status: GuestStatus;
}

const FULL_NAME_RULE =
  `Enter a full name of ${GUEST_FULL_NAME_MIN_CHARACTERS} to ${GUEST_FULL_NAME_MAX_CHARACTERS} characters.`;
const PHONE_RULE =
  "Enter a phone number with 10 to 12 digits.";
const EMAIL_RULE =
  `Enter one valid email address of at most ${GUEST_EMAIL_MAX_CHARACTERS} characters.`;
const ADDRESS_RULE =
  `Enter an address of at most ${GUEST_ADDRESS_MAX_CHARACTERS} characters.`;
const IDENTITY_REFERENCE_RULE =
  `Enter an identity reference of at most ${GUEST_IDENTITY_REFERENCE_MAX_CHARACTERS} characters.`;
const STATUS_RULE = `Choose ${GUEST_STATUSES.join(" or ")}.`;
const ACTION_RULE = "Choose an available form action.";
const UNKNOWN_FIELD_RULE =
  "Remove fields that are not part of this form and try again.";
const UUID_RULE = "Choose a valid guest.";

const CREATE_FIELDS = new Set([
  "_csrf",
  "intent",
  "action",
  "fullName",
  "phone",
  "email",
  "address",
  "identityReference",
]);

const UPDATE_FIELDS = new Set(CREATE_FIELDS);

const STATUS_FIELDS = new Set([
  "_csrf",
  "intent",
  "action",
  "status",
]);

const CREATE_ACTIONS = new Set(["create", "save"]);
const UPDATE_ACTIONS = new Set(["save", "update"]);
const STATUS_ACTIONS: Readonly<Record<string, GuestStatus>> = Object.freeze({
  activate: "active",
  reactivate: "active",
  deactivate: "deactivated",
  "confirm-deactivation": "deactivated",
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(source: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(source, key);
}

function rejectUnknownFields(
  source: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  issues: GuestRequestIssue[],
): void {
  let foundUnknown = false;

  for (const key of Object.getOwnPropertyNames(source)) {
    if (!allowed.has(key)) {
      foundUnknown = true;
      break;
    }
  }

  if (!foundUnknown && Object.getOwnPropertySymbols(source).length > 0) {
    foundUnknown = true;
  }

  if (foundUnknown) {
    issues.push({ field: "form", rule: UNKNOWN_FIELD_RULE });
  }
}

function requireFormBody(body: unknown): Record<string, unknown> {
  if (!isRecord(body)) {
    throw new GuestRequestValidationError([
      { field: "form", rule: "Submit the form again." },
    ]);
  }

  return body;
}

function readString(
  source: Record<string, unknown>,
  key: string,
  rule: string,
  issues: GuestRequestIssue[],
): string | undefined {
  if (!hasOwn(source, key)) {
    return undefined;
  }

  const value = source[key];
  if (typeof value !== "string") {
    issues.push({ field: key, rule });
    return undefined;
  }

  return value;
}

function readAction(
  source: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  issues: GuestRequestIssue[],
): string | undefined {
  const values: string[] = [];

  for (const key of ["intent", "action"] as const) {
    if (!hasOwn(source, key)) {
      continue;
    }

    const value = source[key];
    if (typeof value !== "string" || value.trim().length === 0) {
      issues.push({ field: key, rule: ACTION_RULE });
      continue;
    }

    values.push(value.trim());
  }

  if (values.length === 0) {
    return undefined;
  }

  const [first, ...rest] = values;
  if (rest.some((value) => value !== first)) {
    issues.push({
      field: "intent",
      rule: "Submit only one form action.",
    });
    return undefined;
  }

  if (!allowed.has(first)) {
    issues.push({ field: "intent", rule: ACTION_RULE });
    return undefined;
  }

  return first;
}

function parseOptionalText(
  source: Record<string, unknown>,
  key: string,
  maxCharacters: number,
  rule: string,
  issues: GuestRequestIssue[],
): string | null | undefined {
  if (!hasOwn(source, key)) {
    return undefined;
  }

  const raw = readString(source, key, rule, issues);
  if (raw === undefined) {
    return undefined;
  }

  if (!isGuestOptionalTextValid(raw, maxCharacters)) {
    issues.push({ field: key, rule });
    return undefined;
  }

  return normalizeGuestOptionalText(raw);
}

function parseEmail(
  source: Record<string, unknown>,
  issues: GuestRequestIssue[],
): string | null | undefined {
  if (!hasOwn(source, "email")) {
    return undefined;
  }

  const raw = readString(source, "email", EMAIL_RULE, issues);
  if (raw === undefined) {
    return undefined;
  }

  if (!isGuestEmailValid(raw)) {
    issues.push({ field: "email", rule: EMAIL_RULE });
    return undefined;
  }

  return normalizeGuestOptionalText(raw);
}

function throwIfInvalid(issues: readonly GuestRequestIssue[]): void {
  if (issues.length > 0) {
    throw new GuestRequestValidationError(issues);
  }
}

/** Parses the new-guest form with a strict field allowlist. */
export function parseCreateGuestDto(body: unknown): CreateGuestDto {
  const source = requireFormBody(body);
  const issues: GuestRequestIssue[] = [];
  rejectUnknownFields(source, CREATE_FIELDS, issues);
  readAction(source, CREATE_ACTIONS, issues);

  const rawFullName = readString(
    source,
    "fullName",
    FULL_NAME_RULE,
    issues,
  );
  const fullName = normalizeGuestFullName(rawFullName);
  if (rawFullName === undefined || !isGuestFullNameValid(fullName)) {
    issues.push({ field: "fullName", rule: FULL_NAME_RULE });
  }

  const phone = parseOptionalText(
    source,
    "phone",
    GUEST_PHONE_MAX_CHARACTERS,
    PHONE_RULE,
    issues,
  );
  if (phone && !isGuestPhoneValid(phone)) {
    issues.push({ field: "phone", rule: PHONE_RULE });
  }
  const email = parseEmail(source, issues);
  const address = parseOptionalText(
    source,
    "address",
    GUEST_ADDRESS_MAX_CHARACTERS,
    ADDRESS_RULE,
    issues,
  );
  const identityReference = parseOptionalText(
    source,
    "identityReference",
    GUEST_IDENTITY_REFERENCE_MAX_CHARACTERS,
    IDENTITY_REFERENCE_RULE,
    issues,
  );

  throwIfInvalid(issues);

  return Object.freeze({
    fullName,
    phone: phone === undefined ? null : phone,
    email: email === undefined ? null : email,
    address: address === undefined ? null : address,
    identityReference:
      identityReference === undefined ? null : identityReference,
  });
}

/**
 * Parses a guest edit. Omitted fields are preserved by the service; supplied
 * blank optional fields clear the stored value.
 */
export function parseUpdateGuestDto(body: unknown): UpdateGuestDto {
  const source = requireFormBody(body);
  const issues: GuestRequestIssue[] = [];
  rejectUnknownFields(source, UPDATE_FIELDS, issues);
  readAction(source, UPDATE_ACTIONS, issues);

  const dto: {
    fullName?: string;
    phone?: string | null;
    email?: string | null;
    address?: string | null;
    identityReference?: string | null;
  } = {};

  if (hasOwn(source, "fullName")) {
    const rawFullName = readString(
      source,
      "fullName",
      FULL_NAME_RULE,
      issues,
    );
    const fullName = normalizeGuestFullName(rawFullName);
    if (rawFullName === undefined || !isGuestFullNameValid(fullName)) {
      issues.push({ field: "fullName", rule: FULL_NAME_RULE });
    } else {
      dto.fullName = fullName;
    }
  }

  if (hasOwn(source, "phone")) {
    const phone = parseOptionalText(
      source,
      "phone",
      GUEST_PHONE_MAX_CHARACTERS,
      PHONE_RULE,
      issues,
    );
    if (phone && !isGuestPhoneValid(phone)) {
      issues.push({ field: "phone", rule: PHONE_RULE });
    } else if (phone !== undefined) {
      dto.phone = phone;
    }
  }

  if (hasOwn(source, "email")) {
    const email = parseEmail(source, issues);
    if (email !== undefined) {
      dto.email = email;
    }
  }

  if (hasOwn(source, "address")) {
    const address = parseOptionalText(
      source,
      "address",
      GUEST_ADDRESS_MAX_CHARACTERS,
      ADDRESS_RULE,
      issues,
    );
    if (address !== undefined) {
      dto.address = address;
    }
  }

  if (hasOwn(source, "identityReference")) {
    const identityReference = parseOptionalText(
      source,
      "identityReference",
      GUEST_IDENTITY_REFERENCE_MAX_CHARACTERS,
      IDENTITY_REFERENCE_RULE,
      issues,
    );
    if (identityReference !== undefined) {
      dto.identityReference = identityReference;
    }
  }

  if (
    !hasOwn(source, "fullName") &&
    !hasOwn(source, "phone") &&
    !hasOwn(source, "email") &&
    !hasOwn(source, "address") &&
    !hasOwn(source, "identityReference")
  ) {
    issues.push({
      field: "form",
      rule: "Change at least one guest detail before saving.",
    });
  }

  throwIfInvalid(issues);
  return Object.freeze(dto);
}

/** Parses the activate/deactivate form. */
export function parseGuestStatusDto(body: unknown): GuestStatusDto {
  const source = requireFormBody(body);
  const issues: GuestRequestIssue[] = [];
  rejectUnknownFields(source, STATUS_FIELDS, issues);

  const action = readAction(
    source,
    new Set(Object.keys(STATUS_ACTIONS)),
    issues,
  );

  let status: GuestStatus | undefined;
  if (hasOwn(source, "status")) {
    const rawStatus = readString(
      source,
      "status",
      STATUS_RULE,
      issues,
    );
    if (rawStatus !== undefined) {
      if (!isGuestStatus(rawStatus)) {
        issues.push({ field: "status", rule: STATUS_RULE });
      } else {
        status = rawStatus;
      }
    }
  }

  if (action !== undefined) {
    const actionStatus = STATUS_ACTIONS[action];
    if (status !== undefined && status !== actionStatus) {
      issues.push({
        field: "status",
        rule: "Submit only one guest status.",
      });
    } else {
      status = actionStatus;
    }
  }

  if (status === undefined && !hasOwn(source, "status")) {
    issues.push({ field: "status", rule: STATUS_RULE });
  }

  throwIfInvalid(issues);

  return Object.freeze({ status: status as GuestStatus });
}

/** Rejects malformed route identifiers before any service lookup or write. */
export function parseGuestId(value: unknown): string {
  if (!isGuestUuid(value)) {
    throw new GuestRequestValidationError([
      { field: "id", rule: UUID_RULE },
    ]);
  }

  return value.toLowerCase();
}

export const GUEST_DTO_FIELDS = Object.freeze({
  create: Object.freeze([...CREATE_FIELDS]),
  update: Object.freeze([...UPDATE_FIELDS]),
  status: Object.freeze([...STATUS_FIELDS]),
});

export { isGuestUuid } from "./guest-validation";