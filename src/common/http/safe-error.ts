import { HttpException } from "@nestjs/common";
import type { Request } from "express";

import { formatDate } from "../views/handlebars-view";
import type {
  ErrorPageViewModel,
  FieldErrorViewModel,
  SafeValueViewModel,
} from "../views/view-models";

/**
 * Fixed, staff-safe error copy. No exception message, request value, SQL,
 * environment value, or secret is interpolated into these defaults.
 */
export interface SafeErrorCopy {
  readonly statusCode: number;
  readonly title: string;
  readonly message: string;
  readonly view: string;
}

const SAFE_ERROR_COPY: Readonly<Record<number, SafeErrorCopy>> = Object.freeze({
  400: {
    statusCode: 400,
    title: "Check your details",
    message: "Some details need correcting. Review the messages and try again.",
    view: "errors/400",
  },
  401: {
    statusCode: 401,
    title: "Sign in failed",
    message: "Invalid login credentials",
    view: "errors/401",
  },
  403: {
    statusCode: 403,
    title: "Access denied",
    message:
      "You do not have access to this page. Ask an administrator if you need access.",
    view: "errors/403",
  },
  404: {
    statusCode: 404,
    title: "Page not found",
    message: "The page you asked for is not here. Go home to continue.",
    view: "errors/404",
  },
  409: {
    statusCode: 409,
    title: "We could not save this",
    message: "Review the details and try again.",
    view: "errors/409",
  },
  413: {
    statusCode: 413,
    title: "Details too large",
    message: "The information you sent is too large. Go back and shorten it.",
    view: "errors/413",
  },
  422: {
    statusCode: 422,
    title: "Check your details",
    message: "Some details need correcting. Review the messages and try again.",
    view: "errors/400",
  },
  429: {
    statusCode: 429,
    title: "Too many attempts",
    message: "Wait a few minutes, then try again.",
    view: "errors/429",
  },
  500: {
    statusCode: 500,
    title: "Something went wrong",
    message: "The page could not be loaded. Go home and try again.",
    view: "errors/500",
  },
});

const GENERIC_CLIENT_ERROR: SafeErrorCopy = {
  statusCode: 400,
  title: "Request problem",
  message: "The request could not be completed. Go home and try again.",
  view: "errors/generic",
};

const GENERIC_SERVER_ERROR: SafeErrorCopy = SAFE_ERROR_COPY[500];

export function safeErrorCopy(statusCode: number): SafeErrorCopy {
  const known = SAFE_ERROR_COPY[statusCode];
  if (known) {
    return known;
  }

  return statusCode >= 500 ? GENERIC_SERVER_ERROR : GENERIC_CLIENT_ERROR;
}

/**
 * Only status codes that are safe to reflect are preserved. Body-parser
 * failures carry an HTTP status/type (for example entity.too.large) and keep
 * their 4xx semantics; arbitrary internal errors become HTTP 500.
 */
export function resolveErrorStatus(exception: unknown): number {
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    return isHttpErrorStatus(status) ? status : 500;
  }

  if (isRecord(exception)) {
    const status =
      typeof exception.status === "number"
        ? exception.status
        : typeof exception.statusCode === "number"
          ? exception.statusCode
          : undefined;
    const isHttpMiddlewareError =
      typeof exception.type === "string" || exception.expose === true;

    if (
      status !== undefined &&
      isHttpErrorStatus(status) &&
      isHttpMiddlewareError
    ) {
      return status;
    }
  }

  return 500;
}

function isHttpErrorStatus(status: number): boolean {
  return Number.isInteger(status) && status >= 400 && status <= 599;
}

const SAFE_FIELD_NAME = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
const SENSITIVE_FIELD_NAME =
  /(password|passwd|passphrase|passcode|pwd|secret|token|csrf|cookie|authorization|credential|session|api[-_]?key|private[-_]?key|hash|card|expir|magnetic|track[12]|gateway|processor|^(cvv|cvc|cid|pan)$)/i;

const MAX_SAFE_FIELDS = 50;
const MAX_SAFE_VALUE_LENGTH = 500;
const MAX_ERROR_MESSAGES = 20;
const MAX_ERROR_MESSAGE_LENGTH = 300;
const MAX_SENSITIVE_VALUES = 20;

export function isSensitiveFieldName(fieldName: string): boolean {
  return SENSITIVE_FIELD_NAME.test(fieldName);
}

/**
 * Collects only scalar form values whose field names are not credential,
 * token, cookie, or session material. Values are length-bounded and escaped
 * again by Handlebars when rendered.
 */
export function collectSafeFormState(
  source: unknown,
  sensitiveValues: readonly string[] = [],
): SafeValueViewModel[] {
  if (!isRecord(source)) {
    return [];
  }

  const values: SafeValueViewModel[] = [];

  for (const [name, rawValue] of Object.entries(source)) {
    if (values.length >= MAX_SAFE_FIELDS) {
      break;
    }

    if (!SAFE_FIELD_NAME.test(name) || isSensitiveFieldName(name)) {
      continue;
    }

    const text = toScalarText(rawValue);
    if (text === undefined) {
      continue;
    }

    values.push({
      name,
      label: humanizeFieldName(name),
      value: redactSensitiveValues(
        displaySafeValue(sanitizeText(text, MAX_SAFE_VALUE_LENGTH)),
        sensitiveValues,
      ),
    });
  }

  return values;
}

/** Shows a submitted canonical YYYY-MM-DD date as DD/MMM/YYYY. */
function displaySafeValue(text: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? formatDate(text) : text;
}

/**
 * Reads submitted values only for redaction of accidentally echoed secrets.
 * The raw values are never included in the error view model.
 */
export function collectSensitiveValues(source: unknown): string[] {
  if (!isRecord(source)) {
    return [];
  }

  const values: string[] = [];

  for (const [name, rawValue] of Object.entries(source)) {
    if (!isSensitiveFieldName(name)) {
      continue;
    }

    for (const text of toScalarValues(rawValue)) {
      const normalized = sanitizeText(text, MAX_SAFE_VALUE_LENGTH);

      if (normalized.length >= 4 && values.length < MAX_SENSITIVE_VALUES) {
        values.push(normalized);
      }
    }
  }

  return values;
}

/**
 * Extracts field-level validation messages from the common Nest validation
 * shapes (message arrays, fieldErrors, errors, or constraint maps). Arbitrary
 * exception messages are not used for 401/403/429/500 responses.
 */
export function extractFieldErrors(
  exception: unknown,
  sensitiveValues: readonly string[] = [],
): FieldErrorViewModel[] {
  const response = getExceptionResponse(exception);
  if (response === undefined) {
    return [];
  }

  const errors: FieldErrorViewModel[] = [];

  const add = (field: unknown, rawMessage: unknown): void => {
    if (errors.length >= MAX_ERROR_MESSAGES || typeof rawMessage !== "string") {
      return;
    }

    const message = redactSensitiveValues(
      sanitizeText(rawMessage, MAX_ERROR_MESSAGE_LENGTH),
      sensitiveValues,
    );

    if (!message) {
      return;
    }

    const fieldName =
      typeof field === "string" && SAFE_FIELD_NAME.test(field)
        ? humanizeFieldName(field)
        : undefined;

    errors.push(fieldName ? { field: fieldName, message } : { message });
  };

  if (typeof response === "string") {
    add(undefined, response);
    return errors;
  }

  if (Array.isArray(response)) {
    for (const item of response) {
      add(undefined, item);
    }
    return errors;
  }

  if (!isRecord(response)) {
    return errors;
  }

  const explicit =
    response.fieldErrors ?? response.validationErrors ?? response.errors;

  if (Array.isArray(explicit)) {
    for (const item of explicit) {
      if (typeof item === "string") {
        add(undefined, item);
      } else if (isRecord(item)) {
        const field = firstString(
          item.field,
          item.property,
          item.name,
          item.path,
        );

        if (typeof item.message === "string") {
          add(field, item.message);
        }

        if (Array.isArray(item.messages)) {
          for (const message of item.messages) {
            add(field, message);
          }
        }

        if (isRecord(item.constraints)) {
          for (const message of Object.values(item.constraints)) {
            add(field, message);
          }
        }
      }
    }
  } else if (isRecord(explicit)) {
    for (const [field, value] of Object.entries(explicit)) {
      if (Array.isArray(value)) {
        for (const message of value) {
          add(field, message);
        }
      } else {
        add(field, value);
      }
    }
  }

  if (errors.length === 0) {
    const message = response.message;

    if (Array.isArray(message)) {
      for (const item of message) {
        add(undefined, item);
      }
    } else if (typeof message === "string") {
      add(undefined, message);
    }
  }

  return errors;
}

/**
 * Builds the model used by the generic Handlebars error views. Only the
 * 400/409/422 validation family receives submitted state, and that state is
 * limited to non-sensitive fields. The 500 model is always the fixed copy.
 */
export function buildErrorPageModel(
  statusCode: number,
  exception: unknown,
  request: Request,
): ErrorPageViewModel {
  const copy = safeErrorCopy(statusCode);
  const model: ErrorPageViewModel = {
    pageTitle: copy.title,
    errorMessage: copy.message,
  };

  if (statusCode === 403) {
    // Both refusals need a way forward; the status itself is unchanged.
    const session = request as Request & {
      session?: { mode?: string } | null;
      sessionState?: { status?: string };
    };
    if (session.session?.mode === "restricted") {
      model.passwordChangeRequired = true;
    } else if (session.sessionState?.status === "invalid") {
      model.sessionExpired = true;
    }
  }
  if (statusCode !== 400 && statusCode !== 409 && statusCode !== 422) {
    return model;
  }

  const responseFormState = getResponseFormState(exception);
  const sensitiveValues = [
    ...collectSensitiveValues(request.body),
    ...collectSensitiveValues(responseFormState),
  ];
  const bodyValues = collectSafeFormState(request.body, sensitiveValues);
  const explicitValues = collectSafeFormState(
    responseFormState,
    sensitiveValues,
  );

  model.safeValues = mergeSafeValues(bodyValues, explicitValues);
  model.fieldErrors = extractFieldErrors(exception, sensitiveValues);

  return model;
}

/**
 * JSON is only used when a caller explicitly asks for it and does not accept
 * HTML. The payload contains the same fixed, secret-free copy as the views.
 */
export function buildSafeErrorPayload(
  statusCode: number,
  exception: unknown,
  request: Request,
): Record<string, unknown> {
  const copy = safeErrorCopy(statusCode);
  const payload: Record<string, unknown> = {
    statusCode,
    error: copy.title,
    message: copy.message,
  };

  const detail = getExceptionResponse(exception);
  if (statusCode === 403 && isRecord(detail) && detail.code === "PAGE_EXPIRED") {
    payload.code = detail.code;
  }

  if (statusCode === 400 || statusCode === 409 || statusCode === 422) {
    const responseFormState = getResponseFormState(exception);
    const sensitiveValues = [
      ...collectSensitiveValues(request.body),
      ...collectSensitiveValues(responseFormState),
    ];

    payload.fieldErrors = extractFieldErrors(exception, sensitiveValues).map(
      (item) => ({ field: item.field, message: item.message }),
    );
    payload.formErrors = extractFormErrors(exception, sensitiveValues);
  }

  return payload;
}

/**
 * The same validation messages keyed by submitted field name, so the browser
 * can place each one under its input. Entries without a name apply to the
 * whole form.
 */
export function extractFormErrors(
  exception: unknown,
  sensitiveValues: readonly string[] = [],
): { name?: string; message: string }[] {
  const response = getExceptionResponse(exception);
  if (!isRecord(response)) {
    return [];
  }
  const clean = (message: string): string =>
    redactSensitiveValues(
      sanitizeText(message, MAX_ERROR_MESSAGE_LENGTH),
      sensitiveValues,
    );
  const errors: { name?: string; message: string }[] = [];
  const list = response.fieldErrors ?? response.issues;
  if (Array.isArray(list)) {
    for (const item of list.slice(0, MAX_ERROR_MESSAGES)) {
      if (!isRecord(item)) {
        continue;
      }
      const message = firstString(item.message, item.rule);
      if (message === undefined) {
        continue;
      }
      const name =
        typeof item.field === "string" && SAFE_FIELD_NAME.test(item.field)
          ? item.field
          : undefined;
      errors.push({ name, message: clean(message) });
    }
  }
  if (errors.length === 0 && typeof response.message === "string") {
    errors.push({ message: clean(response.message) });
  }
  return errors;
}

export function prefersJson(request: Request): boolean {
  const accept = request.headers.accept;

  if (typeof accept !== "string" || accept.trim() === "") {
    return false;
  }

  if (/text\/html/i.test(accept)) {
    return false;
  }

  return /application\/json|\+json/i.test(accept);
}

/**
 * Reads a Retry-After value only from a caller-supplied 429 exception
 * payload. The value must be a positive integer number of seconds.
 */
export function extractRetryAfter(exception: unknown): string | undefined {
  const response = getExceptionResponse(exception);

  if (!isRecord(response)) {
    return undefined;
  }

  const candidate =
    response.retryAfter ?? response.retry_after ?? response["retry-after"];

  if (
    typeof candidate === "number" &&
    Number.isInteger(candidate) &&
    candidate > 0 &&
    candidate <= 86400
  ) {
    return String(candidate);
  }

  if (typeof candidate === "string" && /^[1-9][0-9]{0,5}$/.test(candidate)) {
    return candidate;
  }

  return undefined;
}

function getExceptionResponse(exception: unknown): unknown {
  if (!(exception instanceof HttpException)) {
    return undefined;
  }

  return exception.getResponse();
}

function getResponseFormState(exception: unknown): unknown {
  const response = getExceptionResponse(exception);

  if (!isRecord(response)) {
    return undefined;
  }

  return response.formState ?? response.values ?? response.form;
}

function mergeSafeValues(
  primary: SafeValueViewModel[],
  overrides: SafeValueViewModel[],
): SafeValueViewModel[] {
  const merged = new Map<string, SafeValueViewModel>();

  for (const item of primary) {
    merged.set(item.name, item);
  }

  for (const item of overrides) {
    merged.set(item.name, item);
  }

  return [...merged.values()].slice(0, MAX_SAFE_FIELDS);
}

function toScalarText(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value;
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }

  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }

  if (Array.isArray(value)) {
    const parts = value
      .map(toScalarText)
      .filter((part): part is string => part !== undefined);

    return parts.length > 0 ? parts.join(", ") : undefined;
  }

  return undefined;
}

function toScalarValues(value: unknown): string[] {
  if (typeof value === "string") {
    return [value];
  }

  if (Array.isArray(value)) {
    return value.flatMap(toScalarValues);
  }

  return [];
}

function firstString(...values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === "string");
}

function sanitizeText(value: string, maxLength: number): string {
  const withoutControls = value.replace(
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,
    "",
  );
  const normalized = withoutControls.replace(/\s+/g, " ").trim();

  return normalized.length > maxLength
    ? `${normalized.slice(0, maxLength - 1)}…`
    : normalized;
}

function redactSensitiveValues(
  text: string,
  sensitiveValues: readonly string[],
): string {
  let redacted = text;

  for (const value of sensitiveValues) {
    if (value.length >= 4 && redacted.includes(value)) {
      redacted = redacted.split(value).join("[removed]");
    }
  }

  return redacted;
}

export function humanizeFieldName(fieldName: string): string {
  const words = fieldName
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[._-]+/g, " ")
    .trim()
    .toLowerCase();

  if (!words) {
    return "Field";
  }

  return words.charAt(0).toUpperCase() + words.slice(1);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}