import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { DEFAULT_SERVER_LIMITS } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import { handleError } from "../src/middlewares/errors";
import { IMPORT_BUSY_RETRY_SECONDS, oneAtATime } from "../src/middlewares/one-at-a-time";
import { API_PREFIX } from "../src/utils/openapi";
import { createRouter } from "../src/utils/router";
import { WEB_ORIGIN, bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { errorCode } from "./error-body";
import { fixedIdSequence } from "./ids";
import { writeAfterFirstSelectFrom } from "./interleaved-write";

/** Signing up the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

/** Path of the test route of the middleware. */
const ROUTE_PATH = "/alone";

/** Delay that the test route sends in `retry-after`. */
const RETRY_SECONDS = 7;

/** Path of the import of a group. */
const IMPORT_PATH = `${API_PREFIX}/groups/import`;

const nextId = fixedIdSequence();

/** Body sent in chunks whose end the test holds back, so that its request waits in the middle of reading it. */
type HeldBody = {
  readonly stream: ReadableStream<Uint8Array>;
  /** Settles once the server reads past the first byte. */
  readonly reading: Promise<void>;
  /** Sends the rest of the body. */
  readonly release: () => void;
};

/** Route that answers once the test lets it, and counts the requests that reached it. */
type HeldRoute = {
  readonly app: OpenAPIHono;
  readonly reached: () => number;
  readonly release: () => void;
};

function heldBody(content: string): HeldBody {
  const bytes = new TextEncoder().encode(content);
  const reading = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  let pulls = 0;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller): Promise<void> {
      pulls += 1;

      if (pulls === 1) {
        controller.enqueue(bytes.subarray(0, 1));

        return;
      }

      reading.resolve();
      await released.promise;
      controller.enqueue(bytes.subarray(1));
      controller.close();
    },
  });

  return {
    stream,
    reading: reading.promise,
    release: released.resolve,
  };
}

function heldRoute(): HeldRoute {
  const app = createRouter();
  const released = Promise.withResolvers<void>();
  let reached = 0;

  app.post(ROUTE_PATH, oneAtATime(RETRY_SECONDS), async function answerOnceReleased(c): Promise<Response> {
    reached += 1;
    await released.promise;

    return c.text(await c.req.text());
  });
  app.onError(handleError);

  return {
    app,
    reached: () => reached,
    release: released.resolve,
  };
}

async function post(app: OpenAPIHono, body: string | ReadableStream<Uint8Array>): Promise<Response> {
  return await app.request(ROUTE_PATH, {
    method: "POST",
    body,
    duplex: "half",
  });
}

/** Import of a group of one participant and one expense, linked to its participant. */
function smallImport(): string {
  const participantId = nextId();

  return JSON.stringify({
    export: {
      format: "spendid.group",
      version: 1,
      exportedAt: "2026-07-14T09:30:00.000Z",
      group: {
        title: "Small",
        description: null,
        icon: null,
        currencyCode: "EUR",
      },
      participants: [
        {
          id: participantId,
          name: "Solo",
          archived: false,
          anonymized: false,
        },
      ],
      categories: [],
      expenses: [],
    },
    participantId,
  });
}

describe("oneAtATime", () => {
  test("answers 429 rate_limited with retry-after to a request while another one runs, then lets the next through", async () => {
    const route = heldRoute();
    const first = post(route.app, "first");

    await Bun.sleep(0);
    expect(route.reached()).toBe(1);

    const meanwhile = await post(route.app, "meanwhile");

    expect([meanwhile.status, await errorCode(meanwhile), meanwhile.headers.get("retry-after")]).toEqual([
      429,
      "rate_limited",
      String(RETRY_SECONDS),
    ]);

    route.release();

    expect(await (await first).text()).toBe("first");
    expect(await (await post(route.app, "next")).text()).toBe("next");
    expect(route.reached()).toBe(2);
  });

  test("keeps no request out while another one is still sending its body", async () => {
    const route = heldRoute();
    const slow = heldBody("slow");
    const sending = post(route.app, slow.stream);

    await slow.reading;
    route.release();

    expect(await (await post(route.app, "quick")).text()).toBe("quick");

    slow.release();

    expect(await (await sending).text()).toBe("slow");
  });

  test("lets the next request through once a request failed", async () => {
    const app = createRouter();
    let calls = 0;

    app.post(ROUTE_PATH, oneAtATime(RETRY_SECONDS), function failFirst(c): Response {
      calls += 1;

      if (calls === 1) {
        throw new Error("The first request fails.");
      }

      return c.text("done");
    });
    app.onError(handleError);

    expect((await post(app, "first")).status).toBe(500);
    expect((await post(app, "second")).status).toBe(200);
  });
});

describe.each(DATABASE_KINDS)("one import at a time on %s", (kind) => {
  let database: TestDatabase;
  let importer: TestAccount;

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    importer = await signUpAccount(createAccountsApp(database, { rateLimits: {} }), database, "Importer");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("answers 429 rate_limited with retry-after to an import that arrives while another one runs", async () => {
    const waiting = heldBody(smallImport());
    let meanwhile: Response | undefined;
    const answerMeanwhile = writeAfterFirstSelectFrom("memberships", async () => {
      waiting.release();
      meanwhile = await second;
    });
    const app = createAccountsApp(
      {
        ...database,
        db: database.db.withPlugin(answerMeanwhile),
      },
      { rateLimits: {} },
      { limits: DEFAULT_SERVER_LIMITS },
    );
    const second = app.request(IMPORT_PATH, {
      method: "POST",
      headers: {
        origin: WEB_ORIGIN,
        "content-type": "application/json",
        ...bearer(importer.token),
      },
      body: waiting.stream,
      duplex: "half",
    });

    await waiting.reading;

    const first = await requestAs(app, "POST", IMPORT_PATH, importer.token, JSON.parse(smallImport()));

    expect(first.status).toBe(201);
    expect(meanwhile?.status).toBe(429);
    expect(meanwhile === undefined ? undefined : await errorCode(meanwhile)).toBe("rate_limited");
    expect(meanwhile?.headers.get("retry-after")).toBe(String(IMPORT_BUSY_RETRY_SECONDS));
    expect((await requestAs(app, "POST", IMPORT_PATH, importer.token, JSON.parse(smallImport()))).status).toBe(201);
  });
});
