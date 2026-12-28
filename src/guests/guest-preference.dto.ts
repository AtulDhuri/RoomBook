import {
  GUEST_PREFERENCE_DETAILS_MAX_CHARACTERS,
  GuestPreferenceCategory,
  isGuestPreferenceCategory,
  isGuestPreferenceDetailsValid,
  isGuestPreferenceUuid,
  normalizeGuestPreferenceDetails,
} from "./guest-preference-validation";
import {
  GuestRequestIssue,
  GuestRequestValidationError,
} from "./guest.dto";

export const GUEST_PREFERENCE_ACTIONS = Object.freeze({
  Create: "create",
  Add: "add",
  Save: "save",
  Update: "update",
  Delete: "delete",
  Remove: "remove",
  ConfirmDelete: "confirm-delete",
} as const);

export type GuestPreferenceDeleteAction =
  | typeof GUEST_PREFERENCE_ACTIONS.Delete
  | typeof GUEST_PREFERENCE_ACTIONS.Remove
  | typeof GUEST_PREFERENCE_ACTIONS.ConfirmDelete;

export interface CreateGuestPreferenceDto {
  readonly category: GuestPreferenceCategory;
  readonly details: string;
}

export interface UpdateGuestPreferenceDto {
  readonly category?: GuestPreferenceCategory;
  readonly details?: string;
}

export interface DeleteGuestPreferenceDto {
  readonly action: GuestPreferenceDeleteAction;
}

const CATEGORY_RULE = "Choose general, dietary, room, or other.";
const DETAILS_RULE =
  `Enter preference details of 1 to ${GUEST_PREFERENCE_DETAILS_MAX_CHARACTERS} characters without disallowed control characters.`;
const ACTION_RULE = "Choose an available form action.";
const UNKNOWN_FIELD_RULE =
  "Remove fields that are not part of this form and try again.";
const UUID_RULE = "Choose a valid guest preference.";

const CREATE_FIELDS = new Set([
  "_csrf",
  "intent",
  "action",
  "category",
  "details",
]);

const UPDATE_FIELDS = new Set(CREATE_FIELDS);

const DELETE_FIELDS = new Set(["_csrf", "intent", "action"]);

const CREATE_ACTIONS = new Set<string>([
  GUEST_PREFERENCE_ACTIONS.Create,
  GUEST_PREFERENCE_ACTIONS.Add,
  GUEST_PREFERENCE_ACTIONS.Save,
]);

const UPDATE_ACTIONS = new Set<string>([
  GUEST_PREFERENCE_ACTIONS.Save,
  GUEST_PREFERENCE_ACTIONS.Update,
]);

const DELETE_ACTIONS = new Set<string>([
  GUEST_PREFERENCE_ACTIONS.Delete,
  GUEST_PREFERENCE_ACTIONS.Remove,
  GUEST_PREFERENCE_ACTIONS.ConfirmDelete,
]);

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

function throwIfInvalid(issues: readonly GuestRequestIssue[]): void {
  if (issues.length > 0) {
    throw new GuestRequestValidationError(issues);
  }
}

/** Parses the new-preference form with a strict field allowlist. */
export function parseCreateGuestPreferenceDto(
  body: unknown,
): CreateGuestPreferenceDto {
  const source = requireFormBody(body);
  const issues: GuestRequestIssue[] = [];
  rejectUnknownFields(source, CREATE_FIELDS, issues);
  readAction(source, CREATE_ACTIONS, issues);

  const rawCategory = readString(
    source,
    "category",
    CATEGORY_RULE,
    issues,
  );
  if (rawCategory === undefined) {
    if (!hasOwn(source, "category")) {
      issues.push({ field: "category", rule: CATEGORY_RULE });
    }
  } else if (!isGuestPreferenceCategory(rawCategory)) {
    issues.push({ field: "category", rule: CATEGORY_RULE });
  }

  const rawDetails = readString(
    source,
    "details",
    DETAILS_RULE,
    issues,
  );
  if (rawDetails === undefined) {
    if (!hasOwn(source, "details")) {
      issues.push({ field: "details", rule: DETAILS_RULE });
    }
  } else if (!isGuestPreferenceDetailsValid(rawDetails)) {
    issues.push({ field: "details", rule: DETAILS_RULE });
  }

  throwIfInvalid(issues);

  return Object.freeze({
    category: rawCategory as GuestPreferenceCategory,
    details: normalizeGuestPreferenceDetails(rawDetails),
  });
}

/**
 * Parses a preference edit. Omitted fields are preserved by the service.
 */
export function parseUpdateGuestPreferenceDto(
  body: unknown,
): UpdateGuestPreferenceDto {
  const source = requireFormBody(body);
  const issues: GuestRequestIssue[] = [];
  rejectUnknownFields(source, UPDATE_FIELDS, issues);
  readAction(source, UPDATE_ACTIONS, issues);

  const dto: {
    category?: GuestPreferenceCategory;
    details?: string;
  } = {};

  if (hasOwn(source, "category")) {
    const rawCategory = readString(
      source,
      "category",
      CATEGORY_RULE,
      issues,
    );

    if (rawCategory !== undefined) {
      if (!isGuestPreferenceCategory(rawCategory)) {
        issues.push({ field: "category", rule: CATEGORY_RULE });
      } else {
        dto.category = rawCategory;
      }
    }
  }

  if (hasOwn(source, "details")) {
    const rawDetails = readString(
      source,
      "details",
      DETAILS_RULE,
      issues,
    );

    if (rawDetails !== undefined) {
      if (!isGuestPreferenceDetailsValid(rawDetails)) {
        issues.push({ field: "details", rule: DETAILS_RULE });
      } else {
        dto.details = normalizeGuestPreferenceDetails(rawDetails);
      }
    }
  }

  if (!hasOwn(source, "category") && !hasOwn(source, "details")) {
    issues.push({
      field: "form",
      rule: "Change at least one preference field before saving.",
    });
  }

  throwIfInvalid(issues);
  return Object.freeze(dto);
}

/** Parses the remove form. Only explicit delete intents are accepted. */
export function parseDeleteGuestPreferenceDto(
  body: unknown,
): DeleteGuestPreferenceDto {
  const source = requireFormBody(body);
  const issues: GuestRequestIssue[] = [];
  rejectUnknownFields(source, DELETE_FIELDS, issues);

  const action = readAction(source, DELETE_ACTIONS, issues);
  if (action === undefined && issues.length === 0) {
    issues.push({ field: "intent", rule: ACTION_RULE });
  }

  throwIfInvalid(issues);

  return Object.freeze({
    action: action as GuestPreferenceDeleteAction,
  });
}

/** Rejects malformed preference route identifiers before service work. */
export function parseGuestPreferenceId(value: unknown): string {
  if (!isGuestPreferenceUuid(value)) {
    throw new GuestRequestValidationError([
      { field: "preferenceId", rule: UUID_RULE },
    ]);
  }

  return value.toLowerCase();
}

export const GUEST_PREFERENCE_DTO_FIELDS = Object.freeze({
  create: Object.freeze([...CREATE_FIELDS]),
  update: Object.freeze([...UPDATE_FIELDS]),
  delete: Object.freeze([...DELETE_FIELDS]),
});