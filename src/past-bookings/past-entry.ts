import type { Booking } from "../bookings/booking.entity";

/**
 * A completed stay typed in afterwards: it had already ended when it was
 * entered, which a normal booking never has. Such stays were billed outside
 * this application. A past entry for a guest still staying is not one of these,
 * because its check-out happens later.
 */
export function isCompletedPastEntry(booking: Pick<Booking, "checkedOutAt" | "bookedAt">): boolean {
  return booking.checkedOutAt != null && booking.bookedAt != null && booking.checkedOutAt <= booking.bookedAt;
}
