import { defineConfig, devices } from "playwright/test";
import { DESKTOP_WINDOW, LOCALE, PHONE_WINDOW, TIME_ZONE, TIMEOUTS_MS } from "./support/config";
import type { ServerOptions } from "./support/test";

const inCi = process.env["CI"] !== undefined;

export default defineConfig<ServerOptions>({
  globalSetup: "./setup/global-setup.ts",
  outputDir: "test-results",
  // The servers and the browsers share the machine: a few workers finish sooner than many that time out.
  workers: 2,
  fullyParallel: true,
  forbidOnly: inCi,
  retries: 0,
  timeout: TIMEOUTS_MS.test,
  expect: { timeout: TIMEOUTS_MS.expect },
  reporter: inCi ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    testIdAttribute: "data-test",
    locale: LOCALE,
    timezoneId: TIME_ZONE,
    colorScheme: "light",
    actionTimeout: TIMEOUTS_MS.action,
    navigationTimeout: TIMEOUTS_MS.navigation,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // Nothing slides nor grows under a click. The fades remain: the accessibility check waits for their end.
    contextOptions: { reducedMotion: "reduce" },
  },
  projects: [
    {
      name: "desktop",
      testDir: ".",
      testMatch: ["journeys/**/*.spec.ts", "rules/**/*.spec.ts"],
      use: { ...devices["Desktop Chrome"], viewport: DESKTOP_WINDOW },
    },
    {
      name: "phone",
      testDir: "journeys",
      use: { ...devices["Pixel 7"], viewport: PHONE_WINDOW },
    },
  ],
});
