import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import type { Browser, Page } from "playwright";
import { z } from "zod";
import { WEB_CLIENT_DIR, WEB_CLIENT_INDEX } from "../../src/routes/web-client";
import { createOfflineApp } from "../support/accounts";
import { readTestVars } from "../support/test-vars";

const BROWSER_TIMEOUT_MS = 60_000;

/** A page of the client that a visitor without a session reaches. */
const CLIENT_ROUTE = "/sign-in";

/** The other screens of the client that need no session: sign-up and the forgotten password. */
const OTHER_PUBLIC_ROUTES = ["/sign-up", "/forgot-password", "/reset-password?token=token"] as const;

/** The overview: a page of the application shell. */
const SHELL_ROUTE = "/";

/** Window of the large layout, which shows the sidebar. */
const LARGE_WINDOW = { width: 1600, height: 800 } as const;

/** Window lower than the sign-in page. */
const LOW_WINDOW = { width: 1600, height: 300 } as const;

/** Requests of the versioned API, which a test answers itself. */
const API_REQUESTS = /\/v1\//;

/** Root of the application shell, the only element with this attribute. */
const SHELL = "[data-layout]";

/** Alert of a failure, above the shell. */
const SHELL_ALERT = `:has(> ${SHELL}) > [role="alert"]`;

/** Button of the sidebar that opens the account menu, at the bottom of the window. */
const ACCOUNT_MENU = "[data-account-menu]";

/** A page that needs a session: a visitor without one is sent to sign in, and a toast says why. */
const PROTECTED_ROUTE = "/";

/** Reads of the account, which the application without a database cannot refuse itself. */
const ACCOUNT_READS = /\/v1\/(groups|users)\b/;

/** What the server answers to a request without a session. */
const NO_SESSION = { status: 401, json: { code: "unauthenticated", message: "This route needs a session." } };

/** A toast on the screen, drawn in the region that floats over the page. */
const TOAST = '[data-slot="viewport"] > li[data-slot="base"]';

/** Children of the element the application mounts into: present once it has started. */
const APP_ROOT = "#app > *";

/** Semantic color of Nuxt UI that the stylesheet of the colors defines, empty when that stylesheet is missing. */
const PRIMARY_COLOR_VARIABLE = "--ui-primary";

type ColorScheme = "light" | "dark";

/** Card of the screens without navigation, whose spotlight follows the pointer through an inline style property. */
const SPOTLIGHT_CARD = '[data-slot="root"]:has(> [data-slot="spotlight"])';

/** Custom property that the spotlight writes on its card, empty until the pointer moved over it. */
const SPOTLIGHT_VARIABLE = "--spotlight-x";

/**
 * What the page saw, once the pointer moved over its card.
 *
 * The directives it refused, the errors of its console, the primary color it resolved, and the position the
 * spotlight of its card took.
 */
type PageLoad = {
  readonly violations: readonly string[];
  readonly errors: readonly string[];
  readonly primaryColor: string;
  readonly spotlightX: string;
};

const windowScrollParser = z.object({ gutter: z.string(), overflows: z.boolean() });

/** How the window scrolls: the gutter it reserves for its scrollbar, and whether its content is taller than it is. */
type WindowScroll = z.infer<typeof windowScrollParser>;

const READ_WINDOW_SCROLL = `({
  gutter: getComputedStyle(document.documentElement).scrollbarGutter,
  overflows: document.documentElement.scrollHeight > document.documentElement.clientHeight,
})`;

const violationsParser = z.array(z.string());

/** Records, in `violations`, each refusal of the content security policy, which the document reports as an event. */
const RECORD_VIOLATIONS = `
  window.violations = [];
  document.addEventListener("securitypolicyviolation", (event) => {
    window.violations.push(event.effectiveDirective + " " + event.blockedURI + " " + event.sourceFile + ":" + event.lineNumber);
  });
`;

const READ_PRIMARY_COLOR = `getComputedStyle(document.documentElement).getPropertyValue("${PRIMARY_COLOR_VARIABLE}").trim()`;

/** Resolves once the browser has been idle, after the idle callbacks queued before it. */
const WAIT_FOR_IDLE = "new Promise((resolve) => requestIdleCallback(() => resolve()))";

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

/** Moves the pointer across the card of the page, then reads where its spotlight is. */
async function moveSpotlight(page: Page): Promise<string> {
  const card = page.locator(SPOTLIGHT_CARD);
  // The card starts following the pointer in an idle callback queued at mount: idle callbacks run in the order they
  // were queued, so the card follows the pointer once one queued now has run.
  await page.evaluate(WAIT_FOR_IDLE);
  const box = await card.boundingBox();

  if (box === null) {
    return "";
  }

  await page.mouse.move(box.x + box.width / 3, box.y + box.height / 3);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });

  return z
    .string()
    .parse(await card.evaluate((element, name) => element.style.getPropertyValue(name), SPOTLIGHT_VARIABLE));
}

/** Serves the build by the application with its headers, and gives `visit` a headless Chromium and the address. */
async function withBuiltClient<Result>(visit: (browser: Browser, origin: URL) => Promise<Result>): Promise<Result> {
  const app = createOfflineApp({ webClientDir: WEB_CLIENT_DIR });
  const server = Bun.serve({ port: 0, fetch: app.fetch });
  const browser = await chromium.launch();

  try {
    return await visit(browser, server.url);
  } finally {
    await browser.close();
    await server.stop(true);
  }
}

/** Loads a client route of the build and reads what the page saw. */
async function loadBuiltClient(colorScheme: ColorScheme, route: string = CLIENT_ROUTE): Promise<PageLoad> {
  return await withBuiltClient(async (browser, origin) => {
    const page = await browser.newPage({ colorScheme });
    const errors = recordErrors(page);

    await page.addInitScript(RECORD_VIOLATIONS);
    await page.goto(new URL(route, origin).href, { waitUntil: "networkidle" });
    await page.waitForSelector(APP_ROOT);
    const spotlightX = await moveSpotlight(page);

    return {
      spotlightX,
      violations: violationsParser.parse(await page.evaluate("violations")),
      errors,
      primaryColor: z.string().parse(await page.evaluate(READ_PRIMARY_COLOR)),
    };
  });
}

async function readWindowScroll(page: Page): Promise<WindowScroll> {
  return windowScrollParser.parse(await page.evaluate(READ_WINDOW_SCROLL));
}

/** Reads the bottom of an element, in pixels from the top of the window. */
async function bottomOf(page: Page, selector: string): Promise<number> {
  const box = await page.locator(selector).boundingBox();

  if (box === null) {
    throw new Error(`The element ${selector} is not shown.`);
  }

  return box.y + box.height;
}

/** Opens a page without a session, and reads what the policy refused once the toast of the lost session shows. */
async function loadLostSession(): Promise<readonly string[]> {
  return await withBuiltClient(async (browser, origin) => {
    const page = await browser.newPage();

    await page.addInitScript(RECORD_VIOLATIONS);
    await page.route(ACCOUNT_READS, async (route) => {
      await route.fulfill(NO_SESSION);
    });
    await page.goto(new URL(PROTECTED_ROUTE, origin).href);
    await page.locator(TOAST).waitFor();

    return violationsParser.parse(await page.evaluate("violations"));
  });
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
        expect(load.spotlightX).not.toBe("");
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
      expect(load.spotlightX).not.toBe("");
    },
    BROWSER_TIMEOUT_MS,
  );

  test(
    "keeps the window from scrolling under the shell, with and without the alert of a failure",
    async () => {
      await withBuiltClient(async (browser, origin) => {
        const page = await browser.newPage({ viewport: LARGE_WINDOW });

        // The reads fail for another reason than a lost session: the shell stays, under the alert.
        await page.route(API_REQUESTS, async (route) => {
          await route.fulfill({ status: 500, json: {} });
        });
        await page.goto(new URL(SHELL_ROUTE, origin).href);
        await page.waitForSelector(SHELL_ALERT);

        expect(await readWindowScroll(page)).toEqual({ gutter: "auto", overflows: false });
        expect(await bottomOf(page, SHELL)).toBe(LARGE_WINDOW.height);
        expect(await bottomOf(page, ACCOUNT_MENU)).toBeLessThanOrEqual(LARGE_WINDOW.height);

        await page.locator(SHELL_ALERT).getByRole("button").click();
        await page.waitForSelector(SHELL_ALERT, { state: "detached" });

        expect(await readWindowScroll(page)).toEqual({ gutter: "auto", overflows: false });
        expect(await bottomOf(page, SHELL)).toBe(LARGE_WINDOW.height);
      });
    },
    BROWSER_TIMEOUT_MS,
  );

  test(
    "keeps the room of the scrollbar on the sign-in page, where the window scrolls",
    async () => {
      await withBuiltClient(async (browser, origin) => {
        const page = await browser.newPage({ viewport: LOW_WINDOW });

        await page.goto(new URL(CLIENT_ROUTE, origin).href);
        await page.waitForSelector(APP_ROOT);

        expect(await readWindowScroll(page)).toEqual({ gutter: "stable", overflows: true });
      });
    },
    BROWSER_TIMEOUT_MS,
  );

  test(
    "shows the toast of a lost session without a violation",
    async () => {
      expect(await loadLostSession()).toEqual([]);
    },
    BROWSER_TIMEOUT_MS,
  );
});
