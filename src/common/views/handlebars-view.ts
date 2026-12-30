import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";

import Handlebars = require("handlebars");

import {
  BOOTSTRAP_SCRIPT_PATH,
  BOOTSTRAP_STYLESHEET_PATH,
  LOCAL_ASSET_PREFIX,
} from "../http/static-assets";
import {
  ErrorSummaryViewModel,
  FeedbackViewModel,
  FieldErrorViewModel,
} from "./view-models";

/**
 * View engine setup for the server-rendered application.
 *
 * Escaping rules:
 * - Handlebars escapes `{{value}}` output by default.
 * - The compile wrapper below rejects triple-brace output, `{{& value}}`, and
 *   raw blocks, so request or database values can never be emitted as markup.
 * - The only permitted triple-brace expression is `{{{body}}}` in the layout.
 *   `body` is the HTML produced by rendering a trusted view template, not a
 *   request or database value; hbs uses it to compose the layout.
 */

export const DEFAULT_PRODUCT_NAME = "Room Booking and Guest Management";
export const DEFAULT_LAYOUT = "layouts/main";

/**
 * Local asset URLs. They are served from the same origin as the application;
 * no CDN or frontend build is involved. Task 5.1 owns static asset serving.
 */
export const VIEW_ASSETS = {
  bootstrapCss: BOOTSTRAP_STYLESHEET_PATH,
  bootstrapJs: BOOTSTRAP_SCRIPT_PATH,
  applicationCss: `${LOCAL_ASSET_PREFIX}/css/app.css`,
  applicationJs: `${LOCAL_ASSET_PREFIX}/js/layout.js`,
} as const;

export const ERROR_PAGE_TITLES: Readonly<Record<string, string>> = {
  "400": "Check your details",
  "401": "Sign in failed",
  "403": "Access denied",
  "404": "Page not found",
  "409": "We could not save this",
  "413": "Details too large",
  "429": "Too many attempts",
  "500": "Something went wrong",
  generic: "Request problem",
};

export interface ViewEngineApplication {
  engine(extension: string, handler: ExpressEngine): unknown;
  set(setting: string, value: unknown): unknown;
  setLocal(key: string, value: unknown): unknown;
}

export interface HandlebarsViewOptions {
  viewsDirectory: string;
  layout?: string | false;
}

export type ExpressRenderCallback = (
  error: Error | null,
  html?: string,
) => void;

export type ExpressEngine = (
  filename: string,
  options: Record<string, unknown>,
  callback: ExpressRenderCallback,
) => void;

type CompileOptions = Parameters<typeof Handlebars.compile>[1];

interface HbsEngineOptions {
  compileOptions?: CompileOptions;
  runtimeOptions?: Handlebars.RuntimeOptions;
}

interface HbsInstance {
  handlebars: typeof Handlebars;
  __express: ExpressEngine;
}

interface HbsModule {
  create(
    handlebars?: typeof Handlebars,
    options?: HbsEngineOptions,
  ): HbsInstance;
}

// The hbs package ships no type declarations. Its public create() API is the
// only surface used here, so it is described locally instead of adding a
// runtime dependency or a broad `any`.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const hbs = require("hbs") as HbsModule;

const UNESCAPED_OUTPUT = /\{\{\{([\s\S]*?)\}\}\}|\{\{&([\s\S]*?)\}\}/g;

const MAX_FIELD_ERRORS = 20;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function firstString(...values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === "string");
}

function normalizeFieldKey(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[._\-/]+/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function humanizeFieldLabel(value: string): string {
  const words = normalizeFieldKey(value);

  if (!words) {
    return "Field";
  }

  return words.charAt(0).toUpperCase() + words.slice(1);
}

function firstFieldMessage(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  if (Array.isArray(value)) {
    for (const entry of value) {
      const message = firstFieldMessage(entry);

      if (message) {
        return message;
      }
    }

    return "";
  }

  if (isRecord(value)) {
    return (
      firstFieldMessage(value.message) ||
      firstFieldMessage(value.messages) ||
      firstFieldMessage(value.error)
    );
  }

  return "";
}

/**
 * Normalizes the common field-error shapes used by controllers and the safe
 * exception boundary into the `{ field, message }` view contract. Field names
 * are humanized so raw form keys never appear in staff-facing copy.
 */
export function normalizeFieldErrors(errors: unknown): FieldErrorViewModel[] {
  const normalized: FieldErrorViewModel[] = [];

  const add = (field: unknown, rawMessage: unknown): void => {
    if (normalized.length >= MAX_FIELD_ERRORS) {
      return;
    }

    const message = firstFieldMessage(rawMessage);

    if (!message) {
      return;
    }

    const fieldName =
      typeof field === "string" && field.trim() !== ""
        ? humanizeFieldLabel(field)
        : undefined;

    normalized.push(fieldName ? { field: fieldName, message } : { message });
  };

  if (typeof errors === "string") {
    add(undefined, errors);
    return normalized;
  }

  if (Array.isArray(errors)) {
    for (const item of errors) {
      if (typeof item === "string") {
        add(undefined, item);
        continue;
      }

      if (!isRecord(item)) {
        continue;
      }

      const field = firstString(
        item.field,
        item.name,
        item.property,
        item.path,
      );

      if (item.message !== undefined) {
        add(field, item.message);
      }

      if (item.messages !== undefined) {
        add(field, item.messages);
      }

      if (item.message === undefined && item.messages === undefined) {
        add(field, item.error);
      }
    }

    return normalized;
  }

  if (isRecord(errors)) {
    if (
      "field" in errors ||
      "message" in errors ||
      "messages" in errors
    ) {
      const field = firstString(
        errors.field,
        errors.name,
        errors.property,
        errors.path,
      );

      if (errors.message !== undefined) {
        add(field, errors.message);
      }

      if (errors.messages !== undefined) {
        add(field, errors.messages);
      }

      return normalized;
    }

    for (const [field, value] of Object.entries(errors)) {
      add(field, value);
    }
  }

  return normalized;
}

/** Returns the first message belonging to one form field, if any. */
export function fieldErrorMessage(
  errors: unknown,
  fieldName: string,
  fallback?: unknown,
): string {
  const target = normalizeFieldKey(fieldName);

  if (target) {
    for (const item of normalizeFieldErrors(errors)) {
      if (
        item.field !== undefined &&
        normalizeFieldKey(item.field) === target
      ) {
        return item.message;
      }
    }
  }

  return typeof fallback === "string" ? fallback : "";
}

/** Builds the shared error-summary view model from field errors. */
export function fieldErrorSummary(
  errors: unknown,
): ErrorSummaryViewModel {
  return {
    title: "There is a problem",
    items: normalizeFieldErrors(errors).map((item) => ({
      message: item.field
        ? `${item.field}: ${item.message}`
        : item.message,
    })),
  };
}

/**
 * Formats an exact decimal amount for staff-facing INR display. Values are
 * already validated canonical decimal strings; invalid input is returned
 * unchanged so Handlebars can escape it rather than invent a number.
 */
export function formatInrAmount(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }

  const match = /^([0-9]+)(?:\.([0-9]{1,2}))?$/.exec(value.trim());
  if (match === null) {
    return value;
  }

  const major = match[1].replace(/^0+(?=[0-9])/, "");
  const fraction = (match[2] ?? "").padEnd(2, "0");
  const grouped = major.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

  return `INR ${grouped}.${fraction}`;
}

/** "₹42,500" or "₹1,200.50", with Indian digit grouping. */
export function formatRupeeAmount(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9]+(\.[0-9]{1,2})?$/.test(value)) {
    return "";
  }
  const amount = Number(value);
  return `₹${amount.toLocaleString("en-IN", {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

/** Up to two initials for the avatar beside the signed-in user's name. */
export function initialsOf(value: unknown): string {
  return typeof value === "string"
    ? value.trim().split(/\s+/).slice(0, 2).map((word) => word.charAt(0).toUpperCase()).join("")
    : "";
}

export const DATE_DISPLAY_TIME_ZONE = "Asia/Kolkata";

const ENGLISH_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

interface CalendarDateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

interface ZonedDateTimeParts extends CalendarDateParts {
  readonly hour: number;
  readonly minute: number;
}

const KOLKATA_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: DATE_DISPLAY_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function padTwoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

function parseCanonicalDateParts(
  value: string,
): CalendarDateParts | null {
  const match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(value);
  if (match === null) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1000 || month < 1 || month > 12 || day < 1) {
    return null;
  }

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > daysInMonth) {
    return null;
  }

  return { year, month, day };
}

function formatCalendarDate(parts: CalendarDateParts): string {
  const month = ENGLISH_MONTHS[parts.month - 1];
  return `${padTwoDigits(parts.day)}/${month}/${String(parts.year).padStart(4, "0")}`;
}

function zonedDateTimeParts(value: Date): ZonedDateTimeParts | null {
  if (!Number.isFinite(value.getTime())) {
    return null;
  }

  let year: number | undefined;
  let month: number | undefined;
  let day: number | undefined;
  let hour: number | undefined;
  let minute: number | undefined;

  for (const part of KOLKATA_DATE_TIME_FORMATTER.formatToParts(value)) {
    switch (part.type) {
      case "year":
        year = Number(part.value);
        break;
      case "month":
        month = Number(part.value);
        break;
      case "day":
        day = Number(part.value);
        break;
      case "hour":
        hour = Number(part.value);
        break;
      case "minute":
        minute = Number(part.value);
        break;
    }
  }

  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    hour === undefined ||
    minute === undefined ||
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    !Number.isInteger(hour) ||
    !Number.isInteger(minute)
  ) {
    return null;
  }

  return {
    year,
    month,
    day,
    hour: hour === 24 ? 0 : hour,
    minute,
  };
}

/**
 * Formats staff-facing calendar dates as `DD/MMM/YYYY`.
 *
 * Canonical `YYYY-MM-DD` values are read as calendar parts rather than passed
 * through the host time zone, so a date-only value can never shift to an
 * adjacent day. Date instances are formatted in Asia/Kolkata.
 */
export function formatDate(value: unknown): string {
  if (typeof value === "string") {
    const parts = parseCanonicalDateParts(value);
    return parts === null ? value : formatCalendarDate(parts);
  }

  if (value instanceof Date) {
    const parts = zonedDateTimeParts(value);
    return parts === null ? "" : formatCalendarDate(parts);
  }

  return "";
}

/** Formats a Date instant as `DD/MMM/YYYY HH:mm` in Asia/Kolkata. */
export function formatDateTime(value: unknown): string {
  if (!(value instanceof Date)) {
    return "";
  }

  const parts = zonedDateTimeParts(value);
  if (parts === null) {
    return "";
  }

  return `${formatCalendarDate(parts)} ${padTwoDigits(parts.hour)}:${padTwoDigits(parts.minute)}`;
}

/**
 * Throws when a template contains unescaped output. The layout composition
 * placeholder `{{{body}}}` is the sole exception.
 */
export function assertEscapedTemplate(source: string): void {
  const withoutComments = source
    .replace(/\{\{!--[\s\S]*?--\}\}/g, "")
    .replace(/\{\{![\s\S]*?\}\}/g, "");

  UNESCAPED_OUTPUT.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = UNESCAPED_OUTPUT.exec(withoutComments)) !== null) {
    const tripleBraceValue = match[1];
    if (
      tripleBraceValue !== undefined &&
      tripleBraceValue.trim() === "body"
    ) {
      continue;
    }

    throw new Error(
      "Unescaped Handlebars output is not allowed. Use {{value}} escaped output.",
    );
  }

  if (withoutComments.includes("{{{{")) {
    throw new Error("Raw Handlebars blocks are not allowed in views.");
  }
}

/**
 * Creates an isolated Handlebars environment whose compiler rejects
 * unescaped output. Partials and views are compiled through this instance.
 */
export function createEscapedHandlebars(): typeof Handlebars {
  const handlebars = Handlebars.create();
  const compile = handlebars.compile.bind(handlebars);

  handlebars.registerHelper("eq", (left: unknown, right: unknown) => {
    return left === right;
  });

  handlebars.registerHelper(
    "fieldError",
    (errors: unknown, fieldName: unknown, fallback: unknown) => {
      return fieldErrorMessage(
        errors,
        typeof fieldName === "string" ? fieldName : "",
        fallback,
      );
    },
  );

  handlebars.registerHelper("fieldErrorSummary", (errors: unknown) => {
    return fieldErrorSummary(errors);
  });

  handlebars.registerHelper("formatInr", (value: unknown) => {
    return formatInrAmount(value);
  });

  handlebars.registerHelper("formatRupee", (value: unknown) => {
    return formatRupeeAmount(value);
  });

  handlebars.registerHelper("initials", (value: unknown) => {
    return initialsOf(value);
  });

  handlebars.registerHelper("formatDate", (value: unknown) => {
    return formatDate(value);
  });

  handlebars.registerHelper("formatDateTime", (value: unknown) => {
    return formatDateTime(value);
  });

  handlebars.registerHelper("formatInvoiceDate", (value: unknown) => {
    return formatDate(value).replaceAll("/", "-");
  });

  handlebars.compile = ((
    input: unknown,
    options?: CompileOptions,
  ) => {
    if (typeof input === "string") {
      assertEscapedTemplate(input);
    }

    return compile(input, options);
  }) as typeof handlebars.compile;

  return handlebars;
}

function listTemplateFiles(directory: string): string[] {
  const files: string[] = [];

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);

    if (entry.isDirectory()) {
      files.push(...listTemplateFiles(path));
    } else if (entry.isFile() && entry.name.endsWith(".hbs")) {
      files.push(path);
    }
  }

  return files;
}

/**
 * Registers every `views/partials/**\/*.hbs` file under its path-derived
 * name, for example `form-field.hbs` becomes `{{> form-field}}`.
 */
export function registerViewPartials(
  handlebars: typeof Handlebars,
  partialsDirectory: string,
): void {
  if (!existsSync(partialsDirectory)) {
    return;
  }

  for (const filePath of listTemplateFiles(partialsDirectory)) {
    const name = relative(partialsDirectory, filePath)
      .split(sep)
      .join("/")
      .replace(/\.hbs$/, "");
    const source = readFileSync(filePath, "utf8");

    assertEscapedTemplate(source);
    handlebars.registerPartial(name, handlebars.compile(source));
  }
}

function isErrorView(viewsDirectory: string, filename: string): boolean {
  const viewPath = relative(viewsDirectory, filename);

  if (!viewPath || viewPath.startsWith("..")) {
    return false;
  }

  return viewPath.split(/[\\/]/)[0] === "errors";
}

function withSafeErrorDefaults(
  viewsDirectory: string,
  filename: string,
  options: Record<string, unknown>,
): void {
  if (!isErrorView(viewsDirectory, filename)) {
    return;
  }

  // Error pages must stay free of role navigation, logout controls, feedback
  // regions, caller-supplied page headings, and caller-provided identity
  // values. Their own template is the complete content, so the only action
  // is the one defined by the view.
  options.isErrorPage = true;
  options.productName = DEFAULT_PRODUCT_NAME;
  options.assets = { ...VIEW_ASSETS };

  const viewName = filename
    .split(/[\\/]/)
    .pop()
    ?.replace(/\.hbs$/, "");
  const defaultTitle = viewName ? ERROR_PAGE_TITLES[viewName] : undefined;

  options.pageTitle = defaultTitle ?? "Error";
}

function createEngine(
  hbsInstance: HbsInstance,
  viewsDirectory: string,
): ExpressEngine {
  return (filename, options, callback) => {
    withSafeErrorDefaults(viewsDirectory, filename, options);
    hbsInstance.__express(filename, options, callback);
  };
}

/**
 * Configures the NestJS/Express view engine with local layouts, partials, and
 * escaped output only. Call this once during application bootstrap.
 */
export function configureHandlebarsViews(
  app: ViewEngineApplication,
  options: HandlebarsViewOptions,
): void {
  const handlebars = createEscapedHandlebars();
  const layout =
    options.layout === undefined ? DEFAULT_LAYOUT : options.layout;

  registerViewPartials(handlebars, join(options.viewsDirectory, "partials"));

  const hbsInstance = hbs.create(handlebars, {
    runtimeOptions: {
      allowProtoMethodsByDefault: false,
      allowProtoPropertiesByDefault: false,
    },
  });

  app.set("views", options.viewsDirectory);
  app.engine("hbs", createEngine(hbsInstance, options.viewsDirectory));
  app.set("view engine", "hbs");
  app.set("view options", { layout });

  app.setLocal("productName", DEFAULT_PRODUCT_NAME);
  app.setLocal("assets", { ...VIEW_ASSETS });
}

export type {
  ErrorSummaryViewModel,
  FeedbackViewModel,
  FieldErrorViewModel,
};