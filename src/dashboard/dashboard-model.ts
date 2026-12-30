import { METHOD_LABELS } from "../billing/bill-model";
import type { Booking, BookingStatus } from "../bookings/booking.entity";
import { formatMinorUnits, parseExactMoney } from "../common/money/exact-money";
import type { Payment } from "../payments/payment.entity";
import type { PaymentBalanceProjection } from "../payments/payment.service";
import type { Room } from "../rooms/room.entity";

/*
 * Pure view-model builders for the dashboard and the room status cards.
 * Dates are canonical YYYY-MM-DD strings, so string comparison is date order.
 */

export type RoomState = "available" | "reserved" | "occupied" | "deactivated";

const ROOM_STATE_LABELS: Record<RoomState, string> = {
  available: "Available",
  reserved: "Reserved",
  occupied: "Occupied",
  deactivated: "Deactivated",
};

const STATUS_LABELS: Record<BookingStatus, string> = {
  confirmed: "Confirmed",
  checked_in: "Checked in",
  checked_out: "Checked out",
  cancelled: "Cancelled",
  no_show: "No show",
};

const UPCOMING_DAYS = 7;
const LIST_LIMIT = 6;

export interface RoomOccupancy {
  readonly state: RoomState;
  readonly label: string;
  readonly bookingId?: string;
  readonly guestName?: string;
  readonly arrivalDate?: string;
  readonly departureDate?: string;
  readonly overdue: boolean;
  readonly nextArrivalDate?: string;
  readonly nextGuestName?: string;
}

export interface DashboardData {
  readonly businessDate: string;
  readonly selectedDate: string;
  readonly rooms: readonly Room[];
  /** Bookings loaded with their guest and room. */
  readonly bookings: readonly Booking[];
  readonly balances: readonly PaymentBalanceProjection[];
  /** Newest first, loaded with booking and guest. */
  readonly recentPayments: readonly Payment[];
  /** Used only for the greeting. */
  readonly now?: Date;
}

const TIME_ZONE = "Asia/Kolkata";

function count(value: number, one: string): string {
  return `${value} ${one}${value === 1 ? "" : "s"}`;
}

/** "31 Dec", or "Thu, 31 Dec" when `weekday` is asked for. */
function shortDate(date: string, weekday = false): string {
  return new Date(`${date}T00:00:00.000Z`).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    ...(weekday ? { weekday: "short" as const } : {}),
  });
}

function relativeDay(date: string, today: string): string {
  if (date === today) return "Today";
  if (date === addDays(today, 1)) return "Tomorrow";
  if (date === addDays(today, -1)) return "Yesterday";
  return shortDate(date, true);
}

function greetingAt(now: Date): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", hourCycle: "h23" }).format(now),
  );
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

/** The short line under a room's status on its tile. */
function tileNote(room: RoomOccupancy): string {
  if (room.state === "occupied") {
    return ` · out ${shortDate(room.departureDate!)}`;
  }
  if (room.state === "reserved") {
    return " · arriving";
  }
  if (room.state === "deactivated") {
    return "Not in use";
  }
  return room.nextArrivalDate ? `Next: ${shortDate(room.nextArrivalDate)}` : "Free";
}

function guestName(booking: Booking | undefined): string {
  return booking?.guest?.fullName ?? "Guest not available";
}

function byArrival(left: Booking, right: Booking): number {
  return (
    left.arrivalDate.localeCompare(right.arrivalDate) ||
    left.bookingReference.localeCompare(right.bookingReference)
  );
}

function byRoomNumber(
  left: { readonly roomNumber: string },
  right: { readonly roomNumber: string },
): number {
  return left.roomNumber.localeCompare(right.roomNumber, "en", {
    numeric: true,
  });
}

export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** A checked-in guest holds the room until check-out, even when overdue. */
export function roomOccupancy(
  room: { readonly id: string; readonly isActive: boolean },
  bookings: readonly Booking[],
  businessDate: string,
): RoomOccupancy {
  const mine = bookings
    .filter((booking) => booking.roomId === room.id)
    .sort(byArrival);
  const staying = mine.find((booking) => booking.status === "checked_in");
  const reserved = mine.find(
    (booking) =>
      booking.status === "confirmed" &&
      booking.arrivalDate <= businessDate &&
      booking.departureDate > businessDate,
  );
  const next = mine.find(
    (booking) =>
      booking.status === "confirmed" && booking.arrivalDate > businessDate,
  );
  const state: RoomState = staying
    ? "occupied"
    : !room.isActive
      ? "deactivated"
      : reserved
        ? "reserved"
        : "available";
  const current =
    state === "occupied" ? staying : state === "reserved" ? reserved : undefined;

  return {
    state,
    label: ROOM_STATE_LABELS[state],
    bookingId: current?.id,
    guestName: current ? guestName(current) : undefined,
    arrivalDate: current?.arrivalDate,
    departureDate: current?.departureDate,
    overdue: state === "occupied" && current!.departureDate < businessDate,
    nextArrivalDate: next?.arrivalDate,
    nextGuestName: next ? guestName(next) : undefined,
  };
}

export function buildDashboard(data: DashboardData) {
  const { businessDate: today, selectedDate: day, bookings } = data;
  const balances = new Map(
    data.balances.map((balance) => [balance.bookingId, balance]),
  );
  const minor = (value: string | undefined): number =>
    parseExactMoney(value ?? "0.00")?.minorUnits ?? 0;
  const owed = (booking: Booking): number =>
    minor(balances.get(booking.id)?.outstandingBalance);

  const row = (booking: Booking) => ({
    id: booking.id,
    bookingReference: booking.bookingReference,
    guestName: guestName(booking),
    roomNumber: booking.room?.roomNumber ?? "-",
    arrivalDate: booking.arrivalDate,
    departureDate: booking.departureDate,
    status: booking.status,
    statusLabel: STATUS_LABELS[booking.status],
    outstanding: owed(booking) > 0 ? formatMinorUnits(owed(booking)) : "",
    nightsText: count(
      (Date.parse(booking.departureDate) - Date.parse(booking.arrivalDate)) / 86_400_000,
      "night",
    ),
    partyText:
      count(booking.adultCount, "adult") +
      (booking.childCount ? ` · ${count(booking.childCount, "kid")}` : ""),
    arrivesText: relativeDay(booking.arrivalDate, today),
  });

  const rooms = [...data.rooms].sort(byRoomNumber).map((room) => {
    const occupancy = roomOccupancy(room, bookings, today);
    return {
      id: room.id,
      roomNumber: room.roomNumber,
      occupancy,
      tileNote: tileNote(occupancy),
    };
  });
  const inState = (state: RoomState): number =>
    rooms.filter((room) => room.occupancy.state === state).length;

  const expected = bookings.filter(
    (booking) => booking.status !== "cancelled" && booking.status !== "no_show",
  );
  const inHouseOrLeft = (booking: Booking): boolean =>
    booking.status === "checked_in" || booking.status === "checked_out";
  const overdue = (booking: Booking): boolean =>
    booking.status === "checked_in" && booking.departureDate < today;

  const checkIns = expected.filter((booking) => booking.arrivalDate === today);
  const checkOuts = expected.filter(
    (booking) =>
      (booking.departureDate === today && inHouseOrLeft(booking)) ||
      overdue(booking),
  );
  const arrivals = expected
    .filter((booking) => booking.arrivalDate === day)
    .sort(byArrival)
    .map((booking) => ({
      ...row(booking),
      canCheckIn: day === today && booking.status === "confirmed",
    }));
  const departures = expected
    .filter(
      (booking) =>
        (booking.departureDate === day &&
          (inHouseOrLeft(booking) || day > today)) ||
        (day === today && overdue(booking)),
    )
    .sort(byArrival)
    .map((booking) => ({
      ...row(booking),
      canCheckOut: day === today && booking.status === "checked_in",
      overdue: overdue(booking),
    }));

  const lastUpcoming = addDays(today, UPCOMING_DAYS);
  const upcoming = expected
    .filter(
      (booking) =>
        booking.status === "confirmed" &&
        booking.arrivalDate > today &&
        booking.arrivalDate <= lastUpcoming,
    )
    .sort(byArrival);

  // Includes unpaid cancellation and no-show charges.
  const due = bookings.filter((booking) => owed(booking) > 0).sort(byArrival);
  const dueTotal = due.reduce((total, booking) => total + owed(booking), 0);

  return {
    businessDate: today,
    selectedDate: day,
    isToday: day === today,
    dayLabel: day === today ? "Today's" : shortDate(day, true),
    greeting: greetingAt(data.now ?? new Date()),
    stats: {
      totalRooms: rooms.length,
      deactivated: inState("deactivated"),
      available: inState("available"),
      occupied: inState("occupied"),
      reserved: inState("reserved"),
      waiting: checkIns.filter((booking) => booking.status === "confirmed").length,
      leaving: checkOuts.filter((booking) => booking.status === "checked_in").length,
      checkIns: checkIns.length,
      arrived: checkIns.filter(inHouseOrLeft).length,
      checkOuts: checkOuts.length,
      departed: checkOuts.filter((booking) => booking.status === "checked_out")
        .length,
      pendingTotal: formatMinorUnits(dueTotal),
      pendingCount: due.length,
    },
    arrivals,
    departures,
    rooms,
    upcomingCount: upcoming.length,
    upcoming: upcoming.slice(0, LIST_LIMIT).map(row),
    pending: due.slice(0, LIST_LIMIT).map(row),
    recentPayments: data.recentPayments.slice(0, LIST_LIMIT).map((payment) => ({
      bookingId: payment.bookingId,
      bookingReference: payment.booking?.bookingReference ?? "",
      guestName: guestName(payment.booking),
      amount: payment.amount,
      method: METHOD_LABELS[payment.method],
      paidText: relativeDay(
        new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(payment.paidAt),
        today,
      ),
    })),
  };
}
