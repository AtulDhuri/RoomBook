import { isSafeReturnPath, readReturnState } from "../../../src/auth/session-return";

const cookie = (value: string) => ({ headers: { cookie: value } }) as never;
const encoded = (path: string) => Buffer.from(path).toString("base64url");

describe("return-to-page after sign-in", () => {
  it.each(["/", "/bookings", "/bookings?status=checked_in", "/guests/new", "/rooms/abc/edit", "/account/password"])(
    "allows %s",
    (path) => expect(isSafeReturnPath(path)).toBe(true),
  );

  it.each([
    "//evil.example",
    "https://evil.example",
    "/\\evil.example",
    "/%2f%2fevil.example",
    "/bookings/../login",
    "/bookings/%2e%2e/x",
    "/login",
    "/logout",
    "/bookings/rooms?departureDate=x",
    "/assets/x",
    "/bookingsX",
    "/bookings\r\nSet-Cookie: a=b",
    `/bookings?q=${"a".repeat(600)}`,
    "",
  ])("refuses %j", (path) => expect(isSafeReturnPath(path)).toBe(false));

  it("ignores a forged or malformed cookie", () => {
    expect(readReturnState(cookie(`rbs_return=1.${encoded("//evil.example")}`))).toEqual({ expired: true, path: null });
    expect(readReturnState(cookie("rbs_return=yes"))).toEqual({ expired: false, path: null });
    expect(readReturnState(cookie(`rbs_session=a; rbs_return=0.${encoded("/guests")}`))).toEqual({
      expired: false,
      path: "/guests",
    });
  });
});
