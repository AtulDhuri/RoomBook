import { isCanonicalDate, isRoomUuid } from "../rooms/room-validation";
import { BookingFieldIssue, BookingValidationError } from "./booking.service";
import type { EarlyCheckOutCommand, ExtendBookingCommand, ModifyBookingCommand } from "./booking-modification.models";

const MONEY_PATTERN = /^([0-9]+)(?:\.([0-9]{1,2}))?$/;
const MILLISECONDS_PER_DAY = 86_400_000;
const MODIFICATION_FIELDS = ["arrivalDate", "departureDate", "roomId", "confirmTotalChange"] as const;
const EXTENSION_FIELDS = ["departureDate", "confirmTotalChange"] as const;
const EARLY_CHECK_OUT_FIELDS = ["confirmTotalChange"] as const;

export interface ValidatedModifyCommand {
  readonly arrivalDate?: string;
  readonly departureDate?: string;
  readonly roomId?: string;
  readonly confirmTotalChange: boolean;
}

export interface ValidatedExtendCommand {
  readonly departureDate: string;
  readonly confirmTotalChange: boolean;
}

export interface ValidatedEarlyCheckOutCommand {
  readonly confirmTotalChange: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rejectUnknownFields(
  command: Record<string, unknown>,
  allowed: readonly string[],
  issues: BookingFieldIssue[],
): void {
  for (const key of Object.keys(command)) {
    if (!allowed.includes(key)) {
      issues.push({ field: key, rule: "is not an allowed field" });
    }
  }
}

function validateConfirmation(command: Record<string, unknown>, issues: BookingFieldIssue[]): void {
  if (command.confirmTotalChange !== undefined && typeof command.confirmTotalChange !== "boolean") {
    issues.push({ field: "confirmTotalChange", rule: "must be true or false" });
  }
}

export function requireBookingId(value: unknown): string {
  if (!isRoomUuid(value)) {
    throw new BookingValidationError([{ field: "bookingId", rule: "must be a valid identifier" }]);
  }
  return value.toLowerCase();
}

export function validateModificationCommand(command: ModifyBookingCommand): ValidatedModifyCommand {
  const issues: BookingFieldIssue[] = [];
  if (!isRecord(command)) {
    throw new BookingValidationError([{ field: "modification", rule: "a modification request is required" }]);
  }
  rejectUnknownFields(command, MODIFICATION_FIELDS, issues);
  let arrivalDate: string | undefined;
  let departureDate: string | undefined;
  let roomId: string | undefined;

  if (command.arrivalDate !== undefined) {
    if (isCanonicalDate(command.arrivalDate)) arrivalDate = command.arrivalDate;
    else issues.push({ field: "arrivalDate", rule: "must be a real calendar date in YYYY-MM-DD form" });
  }
  if (command.departureDate !== undefined) {
    if (isCanonicalDate(command.departureDate)) departureDate = command.departureDate;
    else issues.push({ field: "departureDate", rule: "must be a real calendar date in YYYY-MM-DD form" });
  }
  if (command.roomId !== undefined) {
    if (isRoomUuid(command.roomId)) roomId = command.roomId.toLowerCase();
    else issues.push({ field: "roomId", rule: "must be a valid identifier" });
  }
  validateConfirmation(command, issues);
  if (issues.length > 0) throw new BookingValidationError(issues);
  return { arrivalDate, departureDate, roomId, confirmTotalChange: command.confirmTotalChange === true };
}

export function validateExtensionCommand(command: ExtendBookingCommand): ValidatedExtendCommand {
  const issues: BookingFieldIssue[] = [];
  if (!isRecord(command)) {
    throw new BookingValidationError([{ field: "extension", rule: "an extension request is required" }]);
  }
  rejectUnknownFields(command, EXTENSION_FIELDS, issues);
  let departureDate = "";
  if (isCanonicalDate(command.departureDate)) departureDate = command.departureDate;
  else issues.push({ field: "departureDate", rule: "must be a real calendar date in YYYY-MM-DD form" });
  validateConfirmation(command, issues);
  if (issues.length > 0) throw new BookingValidationError(issues);
  return { departureDate, confirmTotalChange: command.confirmTotalChange === true };
}

export function validateEarlyCheckOutCommand(command: EarlyCheckOutCommand): ValidatedEarlyCheckOutCommand {
  const issues: BookingFieldIssue[] = [];
  if (!isRecord(command)) {
    throw new BookingValidationError([{ field: "earlyCheckOut", rule: "an early check-out request is required" }]);
  }
  rejectUnknownFields(command, EARLY_CHECK_OUT_FIELDS, issues);
  validateConfirmation(command, issues);
  if (issues.length > 0) throw new BookingValidationError(issues);
  return { confirmTotalChange: command.confirmTotalChange === true };
}

export function nightsBetween(from: string, to: string): number {
  const utc = (value: string): number =>
    Date.UTC(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10)));
  return (utc(to) - utc(from)) / MILLISECONDS_PER_DAY;
}

export function toMinorUnits(value: unknown, label: string): number {
  const match = typeof value === "string" ? MONEY_PATTERN.exec(value.trim()) : null;
  if (match === null) throw new Error(`A stored ${label} is not an exact decimal value.`);
  const major = Number(match[1].replace(/^0+(?=[0-9])/, ""));
  const minorUnits = major * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  if (!Number.isSafeInteger(minorUnits)) throw new Error(`A stored ${label} is outside the safe range.`);
  return minorUnits;
}

export function dateOnly(value: unknown, label: string): string {
  if (!isCanonicalDate(value)) throw new Error(`A stored ${label} is not a canonical date.`);
  return value;
}
