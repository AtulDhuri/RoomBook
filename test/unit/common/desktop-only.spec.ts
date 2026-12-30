import { DESKTOP_REQUIRED_PAGE, isMobilePhone } from "../../../src/common/http/desktop-only";
import { validateEnvironment } from "../../../src/config/env.validation";

const phone = [
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) " +
    "Version/17.0 Mobile/15E148 Safari/604.1",
  "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) " +
    "Chrome/126.0 Mobile Safari/537.36",
  "Mozilla/5.0 (Android 14; Mobile; rv:127.0) Gecko/127.0 Firefox/127.0",
  "Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) " +
    "SamsungBrowser/25.0 Chrome/121.0 Mobile Safari/537.36",
];
const notPhone = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) " +
    "Chrome/126.0 Safari/537.36 Edg/126.0",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) " +
    "Version/17.0 Safari/605.1.15",
  "Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0",
  "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) " +
    "Version/17.0 Mobile/15E148 Safari/604.1",
  "Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
  "Mozilla/5.0 (Android 14; Tablet; rv:127.0) Gecko/127.0 Firefox/127.0",
  "node",
];

describe("desktop-only restriction", () => {
  it.each(phone)("treats a phone as a phone: %s", (agent) => {
    expect(isMobilePhone({ "user-agent": agent })).toBe(true);
  });
  it.each(notPhone)("leaves desktop and tablet alone: %s", (agent) => {
    expect(isMobilePhone({ "user-agent": agent })).toBe(false);
  });
  it("goes by the user agent only, so a hint never restricts a tablet", () => {
    expect(isMobilePhone({ "user-agent": notPhone[4], "sec-ch-ua-mobile": "?1" })).toBe(false);
    expect(isMobilePhone({})).toBe(false);
  });
  it("shows the required wording and no forms or data", () => {
    expect(DESKTOP_REQUIRED_PAGE).toContain("Desktop Version Required");
    expect(DESKTOP_REQUIRED_PAGE).not.toMatch(/<form|<input|<nav|<script/);
  });

  const env = {
    NODE_ENV: "test",
    PORT: "3000",
    DB_HOST: "127.0.0.1",
    DB_PORT: "3306",
    DB_NAME: "x",
    DB_USERNAME: "x",
    DB_PASSWORD: "x",
    SESSION_SECRET: "x".repeat(40),
    COOKIE_SECURE: "false",
  };
  it("restricts phones unless MOBILE_ACCESS_ENABLED is true", () => {
    expect(validateEnvironment(env).http?.mobileAccessEnabled).toBe(false);
    expect(validateEnvironment({ ...env, MOBILE_ACCESS_ENABLED: "false" }).http?.mobileAccessEnabled).toBe(false);
    expect(validateEnvironment({ ...env, MOBILE_ACCESS_ENABLED: "true" }).http?.mobileAccessEnabled).toBe(true);
    expect(() => validateEnvironment({ ...env, MOBILE_ACCESS_ENABLED: "yes" })).toThrow(/MOBILE_ACCESS_ENABLED/);
  });
});
