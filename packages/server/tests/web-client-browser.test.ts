import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import type { Page } from "playwright";
import { z } from "zod";
import { WEB_CLIENT_DIR, WEB_CLIENT_INDEX } from "../src/routes/web-client";
import { createOfflineApp } from "./accounts";
import { readTestVars } from "./test-vars";

const BROWSER_TIMEOUT_MS = 60_000;

/** A page of the client that a visitor without a session reaches. */
const CLIENT_ROUTE = "/sign-in";

/** The other screens of the client that need no session: sign-up and the forgotten password. */
const OTHER_PUBLIC_ROUTES = ["/sign-up", "/forgot-password", "/reset-password?token=token"] as const;

/** Children of the element the application mounts into: present once it has started. */
const APP_ROOT = "#app > *";

/** Semantic color of Nuxt UI that the stylesheet of the colors defines, empty when that stylesheet is missing. */
const PRIMARY_COLOR_VARIABLE = "--ui-primary";

type ColorScheme = "light" | "dark";

/** What the page saw: the directives it refused, the errors of its console, and the primary color it resolved. */
type PageLoad = {
  readonly violations: readonly string[];
  readonly errors: readonly string[];
  readonly primaryColor: string;
};

const violationsParser = z.array(z.string());

/** Records, in `violations`, each refusal of the content security policy, which the document reports as an event. */
const RECORD_VIOLATIONS = `
  window.violations = [];
  document.addEventListener("securitypolicyviolation", (event) => {
    window.violations.push(event.effectiveDirective + " " + event.blockedURI + " " + event.sourceFile + ":" + event.lineNumber);
  });
`;

const READ_PRIMARY_COLOR = `getComputedStyle(document.documentElement).getPropertyValue("${PRIMARY_COLOR_VARIABLE}").trim()`;

function recordErrors(page: Page): readonly string[] {
  const errors: string[] = [];

  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  page.on("pageerror", (error) => errors.push(error.message));

  return errors;
}

/** Loads a client route of the build, served by the application with its headers, in a headless Chromium. */
async function loadBuiltClient(colorScheme: ColorScheme, route: string = CLIENT_ROUTE): Promise<PageLoad> {
  const app = createOfflineApp({ webClientDir: WEB_CLIENT_DIR });
  const server = Bun.serve({ port: 0, fetch: app.fetch });
  const browser = await chromium.launch();

  try {
    const page = await browser.newPage({ colorScheme });
    const errors = recordErrors(page);

    await page.addInitScript(RECORD_VIOLATIONS);
    await page.goto(new URL(route, server.url).href, { waitUntil: "networkidle" });
    await page.waitForSelector(APP_ROOT);

    return {
      violations: violationsParser.parse(await page.evaluate("violations")),
      errors,
      primaryColor: z.string().parse(await page.evaluate(READ_PRIMARY_COLOR)),
    };
  } finally {
    await browser.close();
    await server.stop(true);
  }
}

describe.skipIf(!readTestVars().WEB_CLIENT_BROWSER_TEST)("built web client in Chromium", () => {
  test(
    "loads under the content security policy of the server without a violation, in the colors of each theme",
    async () => {
      expect(existsSync(join(WEB_CLIENT_DIR, WEB_CLIENT_INDEX))).toBe(true);

      const light = await loadBuiltClient("light");
      const dark = await loadBuiltClient("dark");

      for (const load of [light, dark]) {
        expect(load.violations).toEqual([]);
        expect(load.errors).toEqual([]);
        expect(load.primaryColor).not.toBe("");
      }

      expect(dark.primaryColor).not.toBe(light.primaryColor);
    },
    BROWSER_TIMEOUT_MS,
  );

  test.each(OTHER_PUBLIC_ROUTES)(
    "shows %s without a violation",
    async (route) => {
      const load = await loadBuiltClient("light", route);

      expect(load.violations).toEqual([]);
      expect(load.errors).toEqual([]);
    },
    BROWSER_TIMEOUT_MS,
  );
});
