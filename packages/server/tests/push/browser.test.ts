import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { z } from "zod";
import { generateVapidKeys, sendWebPush } from "../../src/push/webpush";
import { readTestVars } from "../../src/utils/vars";
import { TEST_VAPID_SUBJECT } from "./receiver";

const PUSH_TIMEOUT_MS = 90_000;

/** A fresh registration at the push service of Chromium sometimes hangs or gets a 410: retry with a new profile. */
const PUSH_ATTEMPTS = 3;

const SERVICE_WORKER_PATH = "/sw.js";

/** Shows each message, as a `userVisibleOnly` subscription requires, then forwards its text to the page. */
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

/** The page registers the service worker on demand and exposes, as globals, `subscribe` and the first message received. */
const PAGE = `<!doctype html>
<script>
  window.received = new Promise((resolve) => navigator.serviceWorker.addEventListener("message", (event) => resolve(event.data)));

  window.subscribe = async ({ applicationServerKey, serviceWorkerPath }) => {
    const registration = await navigator.serviceWorker.register(serviceWorkerPath);
    await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });

    return subscription.toJSON();
  };
</script>`;

type PushOutcome = {
  status: number;
  received: string;
};

const subscriptionParser = z.object({
  endpoint: z.string(),
  keys: z.object({
    p256dh: z.string(),
    auth: z.string(),
  }),
});

function serveTestPage(request: Request): Response {
  if (new URL(request.url).pathname === SERVICE_WORKER_PATH) {
    return new Response(SERVICE_WORKER, { headers: { "content-type": "text/javascript" } });
  }

  return new Response(PAGE, { headers: { "content-type": "text/html" } });
}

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
      const subscription = subscriptionParser.parse(
        await page.evaluate(
          `subscribe(${JSON.stringify({
            applicationServerKey: keys.publicKey,
            serviceWorkerPath: SERVICE_WORKER_PATH,
          })})`,
        ),
      );
      const status = await sendWebPush(subscription, payload, {
        ...keys,
        subject: TEST_VAPID_SUBJECT,
      });

      return {
        status,
        received: z.string().parse(await page.evaluate("received")),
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
