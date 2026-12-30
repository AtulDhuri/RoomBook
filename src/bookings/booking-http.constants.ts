/** Root-relative controller path. Every route allows Admin and Staff unless narrowed. */
export const BOOKING_ROUTE = "bookings";
export const BOOKING_BASE_PATH = `/${BOOKING_ROUTE}`;

export const BOOKING_VIEWS = Object.freeze({
  list: "bookings/list",
  availability: "bookings/availability",
  new: "bookings/new",
  walkIn: "bookings/walk-in",
  detail: "bookings/detail",
  checkOut: "bookings/check-out",
  cancel: "bookings/cancel",
  noShow: "bookings/no-show",
  edit: "bookings/edit",
  editReview: "bookings/edit-review",
  extend: "bookings/extend",
  extendReview: "bookings/extend-review",
  earlyCheckOut: "bookings/early-check-out",
} as const);
