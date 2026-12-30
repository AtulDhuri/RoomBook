import { defineConfig, devices } from "@playwright/test";
import * as os from "node:os";
import * as path from "node:path";

const out = path.join(os.tmpdir(), "rb-browser-qa");

/** Run after `node test/browser/qa-server.js` reports that it is ready. */
export default defineConfig({
  testDir: ".",
  testMatch: "qa-*.spec.ts",
  outputDir: path.join(out, "results"),
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 7_000 },
  reporter: [["list"], ["json", { outputFile: path.join(out, process.env.QA_REPORT ?? "report.json") }]],
  use: { ignoreHTTPSErrors: true, screenshot: "only-on-failure", actionTimeout: 10_000 },
  projects: [
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    {
      name: "tablet",
      use: { browserName: "chromium", viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true },
    },
    {
      name: "mobile",
      use: { browserName: "chromium", viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true },
    },
    {
      name: "mobile-small",
      use: { browserName: "chromium", viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true },
    },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit-desktop", use: { ...devices["Desktop Safari"] } },
    { name: "webkit-iphone", use: { ...devices["iPhone 13"] } },
  ],
});
