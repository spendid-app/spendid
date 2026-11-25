import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { generateVapidKeys, sendWebPush } from "../../src/push/webpush";
import type { PushSubscription } from "../../src/push/webpush";
import { readTestVars } from "../../src/utils/vars";
import { TEST_VAPID_SUBJECT } from "./receiver";

/** Time given to one attempt: start the browser, subscribe, send and receive. */
const PUSH_TIMEOUT_MS = 45_000;

/**
 * Attempts before the test fails.
 *
 * A fresh registration at the push service of Chromium sometimes hangs or is answered 410 at once, so each attempt
 * starts again from a new profile.
 */
const PUSH_ATTEMPTS = 3;

/** Path of the service worker served to the browser. */
const SERVICE_WORKER_PATH = "/sw.js";

/**
 * Service worker of the test page: shows each push message and passes its text to the page.
 *
 * `userVisibleOnly` subscriptions must show a notification for every message, so the worker does both.
 */
const SERVICE_WORKER = `
self.addEventListener("push", (event) => {
  const text = event.data ? event.data.text() : "";
  event.waitUntil(
    self.registration
      .showNotification("spendid", { body: text })
      .then(() => self.clients.matchAll({ includeUncontrolled: true }))
      .then((clients) => clients.forEach((client) => client.postMessage(text))),
  );
});
`;

/** Test page: keeps the first message forwarded by the service worker. */
const PAGE = `<!doctype html>
<script>
  window.received = new Promise((resolve) => navigator.serviceWorker.addEventListener("message", (event) => resolve(event.data)));
</script>`;

/** Result of one push sent to the browser. */
type PushOutcome = {
  status: number;
  received: string;
};

/** Options that `subscribeInPage` receives from the test. */
type SubscribeOptions = {
  applicationServerKey: string;
  serviceWorkerPath: string;
};

/** Part of the browser push subscription that the test reads. */
type BrowserSubscription = { toJSON(): unknown };

/** Part of the browser service worker registration that the test uses. */
type BrowserRegistration = {
  pushManager: {
    subscribe(options: { userVisibleOnly: boolean; applicationServerKey: string }): Promise<BrowserSubscription>;
  };
};

/**
 * Browser globals that the page functions use.
 *
 * The server compiles without the DOM library, so the page functions read these globals through this type.
 */
type PageGlobals = {
  navigator: { serviceWorker: { register(path: string): Promise<BrowserRegistration>; ready: Promise<unknown> } };
  received: Promise<string>;
};

/**
 * Serves the test page and its service worker, on localhost so that the browser treats it as a secure context.
 *
 * @param request - Request of the browser.
 * @returns The service worker or the page.
 */
function serveTestPage(request: Request): Response {
  if (new URL(request.url).pathname === SERVICE_WORKER_PATH) {
    return new Response(SERVICE_WORKER, { headers: { "content-type": "text/javascript" } });
  }

  return new Response(PAGE, { headers: { "content-type": "text/html" } });
}

/**
 * Registers the service worker and subscribes to push in the page.
 *
 * @param options - VAPID public key of the server and path of the service worker.
 * @returns The subscription, as the web app would send it to the server.
 */
async function subscribeInPage({
  applicationServerKey,
  serviceWorkerPath,
}: SubscribeOptions): Promise<PushSubscription> {
  const { serviceWorker } = (globalThis as unknown as PageGlobals).navigator;
  const registration = await serviceWorker.register(serviceWorkerPath);
  await serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey,
  });

  return subscription.toJSON() as PushSubscription;
}

/**
 * Waits in the page for the first message forwarded by the service worker.
 *
 * @returns The text of the message.
 */
async function receivedInPage(): Promise<string> {
  return (globalThis as unknown as PageGlobals).received;
}

/**
 * Subscribes a fresh Chromium profile to push, sends it a message from Bun and waits for its service worker.
 *
 * @param payload - Text of the message.
 * @returns The HTTP status of the push service and the text that the service worker received.
 */
async function pushThroughChromium(payload: string): Promise<PushOutcome> {
  const server = Bun.serve({
    port: 0,
    fetch: serveTestPage,
  });
  const profile = await mkdtemp(join(tmpdir(), "spendid-push-"));

  try {
    // Chromium refuses push in incognito contexts, so the test needs a persistent profile; the "chromium" channel
    // is the full browser in its new headless mode, the default headless shell has no push service.
    const context = await chromium.launchPersistentContext(profile, {
      channel: "chromium",
      headless: true,
    });

    try {
      await context.grantPermissions(["notifications"], { origin: server.url.origin });
      const page = await context.newPage();
      await page.goto(server.url.href);
      const keys = generateVapidKeys();
      const subscription = await page.evaluate(subscribeInPage, {
        applicationServerKey: keys.publicKey,
        serviceWorkerPath: SERVICE_WORKER_PATH,
      });
      const status = await sendWebPush(subscription, payload, {
        ...keys,
        subject: TEST_VAPID_SUBJECT,
      });

      return {
        status,
        received: await page.evaluate(receivedInPage),
      };
    } finally {
      await context.close();
    }
  } finally {
    await server.stop();
    await rm(profile, {
      recursive: true,
      force: true,
    });
  }
}

describe.skipIf(!readTestVars().PUSH_BROWSER_TEST)("web-push to Chromium", () => {
  test(
    "delivers a message through the push service of the browser",
    async () => {
      const payload = `Pushed by Bun ${Bun.version}.`;
      const outcome = await pushThroughChromium(payload);

      expect(outcome.status).toBe(201);
      expect(outcome.received).toBe(payload);
    },
    {
      timeout: PUSH_TIMEOUT_MS,
      retry: PUSH_ATTEMPTS - 1,
    },
  );
});
