/**
 * Injectable source of the server's current instant.
 *
 * Business dates and all persisted timestamps derive from this clock. HTTP
 * request values, browser clocks, and form fields are never consulted.
 */
export interface ServerClock {
  now(): Date;
}

export const SERVER_CLOCK = Symbol("SERVER_CLOCK");

export const SYSTEM_SERVER_CLOCK: ServerClock = Object.freeze({
  now: (): Date => new Date(),
});
