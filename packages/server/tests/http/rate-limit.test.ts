import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import {
  DEFAULT_SERVER_LIMITS,
  MAX_CATEGORIES_PER_GROUP,
  MAX_MUTATIONS_PER_BATCH,
  SNAPSHOT_PAGE_SIZE,
} from "@spendid/shared";
import { migrateToLatest } from "../../src/db/migrator";
import { DEFAULT_ACCOUNT_RATE_RULES } from "../../src/middlewares/account-rate-limit";
import { DEFAULT_AUTH_RATE_RULES } from "../../src/middlewares/auth-rate-limit";
import type { AuthRateRules } from "../../src/middlewares/auth-rate-limit";
import { defineRoute } from "../../src/routes/route-policy";
import { API_PREFIX } from "../../src/utils/openapi";
import { RateLimiter } from "../../src/utils/rate-limiter";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import {
  ALICE,
  PASSWORD,
  TEST_ACCOUNT_RATE_RULES,
  WEB_ORIGIN,
  bearer,
  createAccountsApp,
  postJson,
  signInForToken,
  signUp,
  signUpAccount,
} from "../support/accounts";
import { evenExpense } from "../support/expense-mutations";
import { ownerGroup } from "../support/group-api";
import { fixedIdSequence } from "../support/ids";
import { expectRateLimited } from "../support/rate-limited";
import { expenseUpsert, postMutations, readChangesPage, readSnapshotPages } from "../support/sync-api";
import { SETUP_TIMEOUT_MS } from "../support/timeouts";

const START = 1_767_225_600_000;

const WINDOW_MS = 60_000;

const LIMIT = { max: 2, windowMs: WINDOW_MS };

/** Limit of the password changes of an address, above that of an account so that each can be reached alone. */
const PASSWORD_CHANGE_IP_LIMIT = { max: 3, windowMs: WINDOW_MS };

/** Batches of an outbox that holds 5000 changes, more than anyone makes without a network. */
const LONG_OUTBOX_BATCHES = 5000 / MAX_MUTATIONS_PER_BATCH;

/**
 * Pages of the largest size that hold the snapshot of a group that reached every default limit.
 *
 * It has as many members as participants. A client that asks for smaller pages sends more requests, and may wait for
 * the next window.
 */
const FULL_GROUP_PAGES = Math.ceil(
  (2 * DEFAULT_SERVER_LIMITS.participantsPerGroup +
    MAX_CATEGORIES_PER_GROUP +
    DEFAULT_SERVER_LIMITS.expensesPerGroup * (1 + DEFAULT_SERVER_LIMITS.photosPerExpense)) /
    SNAPSHOT_PAGE_SIZE,
);

/** Clock that a test moves by hand. */
type ManualClock = {
  readonly now: () => number;
  readonly advance: (ms: number) => void;
};

function manualClock(): ManualClock {
  let now = START;

  return {
    now: () => now,
    advance: (ms) => {
      now += ms;
    },
  };
}

describe("RateLimiter", () => {
  test("allows the requests of a key up to the limit, then refuses with the seconds left in the window", () => {
    const clock = manualClock();
    const limiter = new RateLimiter(clock.now);
    const decisions = [limiter.consume("a", LIMIT), limiter.consume("a", LIMIT)];

    clock.advance(WINDOW_MS / 2 + 1);
    decisions.push(limiter.consume("a", LIMIT));

    expect(decisions).toEqual([{ allowed: true }, { allowed: true }, { allowed: false, retryAfterSeconds: 30 }]);
  });

  test("counts each key on its own", () => {
    const limiter = new RateLimiter(manualClock().now);

    limiter.consume("a", LIMIT);
    limiter.consume("a", LIMIT);

    expect(limiter.consume("b", LIMIT)).toEqual({ allowed: true });
  });

  test("opens a new window once the previous one ended", () => {
    const clock = manualClock();
    const limiter = new RateLimiter(clock.now);

    for (let request = 0; request <= LIMIT.max; request += 1) {
      limiter.consume("a", LIMIT);
    }

    clock.advance(WINDOW_MS);

    expect(limiter.consume("a", LIMIT)).toEqual({ allowed: true });
  });

  test("never answers a wait shorter than one second", () => {
    const clock = manualClock();
    const limiter = new RateLimiter(clock.now);

    limiter.consume("a", LIMIT);
    limiter.consume("a", LIMIT);
    clock.advance(WINDOW_MS - 1);

    expect(limiter.consume("a", LIMIT)).toEqual({ allowed: false, retryAfterSeconds: 1 });
  });

  test("stores a key of any length under a bounded one", () => {
    const limiter = new RateLimiter(manualClock().now);
    const stored = spyOn(Map.prototype, "set");

    limiter.consume("a".repeat(65_536), LIMIT);
    const lengths = stored.mock.calls.map(([key]) => String(key).length);

    stored.mockRestore();

    expect(lengths).toEqual([44]);
  });
});

describe("default limits", () => {
  test("cover sign-in, sign-up, password reset and verification e-mails, per address, and per account where the body names one", () => {
    expect(
      Object.fromEntries(
        Object.entries(DEFAULT_AUTH_RATE_RULES).map(([path, rule]) => [path, rule.perAccount !== undefined]),
      ),
    ).toEqual({
      "/sign-in/email": true,
      "/sign-up/email": true,
      "/request-password-reset": true,
      "/reset-password": false,
      "/send-verification-email": true,
    });
  });
});

const RULES: AuthRateRules = {
  "/sign-in/email": { perIp: { max: 3, windowMs: WINDOW_MS }, perAccount: LIMIT },
  "/sign-up/email": { perIp: LIMIT, perAccount: LIMIT },
  "/request-password-reset": { perIp: LIMIT, perAccount: LIMIT },
  "/reset-password": { perIp: LIMIT },
  "/send-verification-email": { perIp: LIMIT, perAccount: LIMIT },
};

async function postFrom(app: OpenAPIHono, address: string, path: string, body: unknown): Promise<Response> {
  return await postJson(app, `/auth${path}`, body, { "x-forwarded-for": address });
}

async function postFormFrom(
  app: OpenAPIHono,
  address: string,
  path: string,
  fields: Readonly<Record<string, string>>,
): Promise<Response> {
  return await app.request(`/auth${path}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: WEB_ORIGIN, "x-forwarded-for": address },
    body: new URLSearchParams(fields).toString(),
  });
}

/** Sends the same request several times at once; the limiter counts each of them. */
async function postTimes(count: number, send: () => Promise<Response>): Promise<Response[]> {
  return await Promise.all(Array.from({ length: count }, send));
}

async function signedIn(app: OpenAPIHono, email: string): Promise<string> {
  await signUp(app, { email, password: PASSWORD, name: "Bob" });

  return await signInForToken(app, email);
}

/** On SQLite only: the limits count the requests in memory, whatever the database, and this test sends hundreds. */
describe("the default limits of the signed-in accounts", () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await openEmptyDatabase("sqlite");
    await migrateToLatest(database);
  });

  afterAll(async () => {
    await database.destroy();
  });

  test(
    "let an account send a long outbox, then load a full group in pages of the largest size, within the same minute",
    async () => {
      const app = createAccountsApp(database, {
        now: manualClock().now,
        rateLimits: {},
        accountRateRules: DEFAULT_ACCOUNT_RATE_RULES,
      });
      const nextId = fixedIdSequence();
      const account = await signUpAccount(app, database, "Rose");
      const [group] = await ownerGroup(app, database.db, account, nextId());
      const newExpense = (): ReturnType<typeof expenseUpsert> =>
        expenseUpsert(nextId, nextId(), evenExpense(group.participantId, [group.participantId]));

      await postMutations(app, account, group.id, Array.from({ length: MAX_MUTATIONS_PER_BATCH }, newExpense));

      for (let batch = 1; batch < LONG_OUTBOX_BATCHES; batch += 1) {
        // oxlint-disable-next-line no-await-in-loop -- A client sends its batches one after the other.
        await postMutations(app, account, group.id, [newExpense()]);
      }

      // Pages of one row: as many requests as a full group takes in pages of the largest size.
      const pages = await readSnapshotPages(app, account, group.id, 1);

      await readChangesPage(app, account, group.id, { since: 0 });
      expect(pages.length).toBeGreaterThanOrEqual(FULL_GROUP_PAGES);
    },
    SETUP_TIMEOUT_MS,
  );
});

describe.each(DATABASE_KINDS)("rate limits of authentication on %s", (kind) => {
  let database: TestDatabase;

  function appWithClock(clock: ManualClock): OpenAPIHono {
    return createAccountsApp(database, { rateLimits: RULES, now: clock.now, trustProxy: true });
  }

  function passwordChangeApp(): OpenAPIHono {
    return createAccountsApp(database, {
      now: manualClock().now,
      rateLimits: {},
      accountRateRules: {
        ...TEST_ACCOUNT_RATE_RULES,
        "change-password": { perAccount: LIMIT, perIp: PASSWORD_CHANGE_IP_LIMIT },
      },
      trustProxy: true,
    });
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("sign-in beyond the limit of an account answers 429 rate_limited, from any address", async () => {
    const clock = manualClock();
    const app = appWithClock(clock);
    const credentials = { email: ALICE.email, password: PASSWORD };

    await postFrom(app, "192.0.2.1", "/sign-in/email", credentials);
    await postFrom(app, "192.0.2.2", "/sign-in/email", credentials);
    clock.advance(WINDOW_MS / 4);

    await expectRateLimited(await postFrom(app, "192.0.2.3", "/sign-in/email", credentials), "45");
  });

  test("the account counts by its address whatever its case", async () => {
    const app = appWithClock(manualClock());

    await postFrom(app, "192.0.2.1", "/sign-in/email", { email: "Bob@Example.org", password: PASSWORD });
    await postFrom(app, "192.0.2.2", "/sign-in/email", { email: "bob@example.org", password: PASSWORD });

    await expectRateLimited(
      await postFrom(app, "192.0.2.3", "/sign-in/email", { email: " BOB@example.org ", password: PASSWORD }),
      "60",
    );
  });

  test("form-encoded sign-ins count against the limit of their account, from any address", async () => {
    const app = appWithClock(manualClock());
    const credentials = { email: "judy@example.org", password: "not the password" };

    expect((await postFormFrom(app, "192.0.2.51", "/sign-in/email", credentials)).status).toBe(401);
    expect((await postFormFrom(app, "192.0.2.52", "/sign-in/email", credentials)).status).toBe(401);

    await expectRateLimited(await postFormFrom(app, "192.0.2.53", "/sign-in/email", credentials), "60");
  });

  test("form-encoded and JSON requests share the limit of their account", async () => {
    const app = appWithClock(manualClock());
    const credentials = { email: "kim@example.org", password: PASSWORD };

    await postFrom(app, "192.0.2.61", "/sign-in/email", credentials);
    await postFormFrom(app, "192.0.2.62", "/sign-in/email", { ...credentials, email: " KIM@example.org " });

    await expectRateLimited(await postFrom(app, "192.0.2.63", "/sign-in/email", credentials), "60");
  });

  test("form-encoded sign-ups count against the limit of their account", async () => {
    const app = appWithClock(manualClock());
    const fields = { email: "liam@example.org", password: PASSWORD, name: "Liam" };

    await postFormFrom(app, "192.0.2.71", "/sign-up/email", fields);
    await postFormFrom(app, "192.0.2.72", "/sign-up/email", fields);

    await expectRateLimited(await postFormFrom(app, "192.0.2.73", "/sign-up/email", fields), "60");
  });

  test("sign-in beyond the limit of an address answers 429 rate_limited, for any account", async () => {
    const app = appWithClock(manualClock());

    await Promise.all(
      ["one", "two", "three"].map(
        async (name) =>
          await postFrom(app, "198.51.100.7", "/sign-in/email", { email: `${name}@example.org`, password: PASSWORD }),
      ),
    );

    await expectRateLimited(
      await postFrom(app, "198.51.100.7", "/sign-in/email", { email: "four@example.org", password: PASSWORD }),
      "60",
    );
    expect(
      (await postFrom(app, "198.51.100.8", "/sign-in/email", { email: "four@example.org", password: PASSWORD })).status,
    ).toBe(401);
  });

  test("a sign-in refused by the limit of its address does not count against its account", async () => {
    const app = appWithClock(manualClock());
    const victim = { email: "mona@example.org", password: PASSWORD };
    const filler = { email: "nobody@example.org", password: PASSWORD };

    await postTimes(3, async () => await postFrom(app, "198.51.100.20", "/sign-in/email", filler));
    await postTimes(LIMIT.max + 1, async () => await postFrom(app, "198.51.100.20", "/sign-in/email", victim));

    expect((await postFrom(app, "198.51.100.21", "/sign-in/email", victim)).status).toBe(401);
  });

  test("the addresses of one IPv6 /64 share the limit of an address", async () => {
    const app = appWithClock(manualClock());
    const body = { token: "unknown", newPassword: PASSWORD };

    await postFrom(app, "2001:db8:1:2::1", "/reset-password", body);
    await postFrom(app, "2001:DB8:0001:0002:ffff::2", "/reset-password", body);

    await expectRateLimited(await postFrom(app, "2001:db8:1:2:a:b:c:d", "/reset-password", body), "60");
    expect((await postFrom(app, "2001:db8:1:3::1", "/reset-password", body)).status).toBe(400);
  });

  test("IPv4 addresses mapped into IPv6 are limited each on their own", async () => {
    const app = appWithClock(manualClock());
    const body = { token: "unknown", newPassword: PASSWORD };

    await postTimes(LIMIT.max, async () => await postFrom(app, "::ffff:192.0.2.81", "/reset-password", body));

    expect((await postFrom(app, "::ffff:192.0.2.82", "/reset-password", body)).status).toBe(400);
    await expectRateLimited(await postFrom(app, "192.0.2.81", "/reset-password", body), "60");
  });

  test("sign-up and password reset answer 429 rate_limited beyond their limit", async () => {
    const app = appWithClock(manualClock());
    const signUpBody = { email: "carol@example.org", password: PASSWORD, name: "Carol" };
    const resetBody = { email: "carol@example.org" };

    await postTimes(LIMIT.max, async () => await postFrom(app, "203.0.113.1", "/sign-up/email", signUpBody));
    await postTimes(LIMIT.max, async () => await postFrom(app, "203.0.113.1", "/request-password-reset", resetBody));
    await postTimes(
      LIMIT.max,
      async () => await postFrom(app, "203.0.113.1", "/reset-password", { token: "unknown", newPassword: PASSWORD }),
    );

    await expectRateLimited(await postFrom(app, "203.0.113.1", "/sign-up/email", signUpBody), "60");
    await expectRateLimited(await postFrom(app, "203.0.113.1", "/request-password-reset", resetBody), "60");
    await expectRateLimited(
      await postFrom(app, "203.0.113.1", "/reset-password", { token: "unknown", newPassword: PASSWORD }),
      "60",
    );
  });

  test("a verification e-mail beyond the limit of an account answers 429 rate_limited, from any address", async () => {
    const app = appWithClock(manualClock());
    const body = { email: "erin@example.org" };

    await postFrom(app, "192.0.2.21", "/send-verification-email", body);
    await postFrom(app, "192.0.2.22", "/send-verification-email", body);

    await expectRateLimited(await postFrom(app, "192.0.2.23", "/send-verification-email", body), "60");
  });

  test("a new window lets the requests through again", async () => {
    const clock = manualClock();
    const app = appWithClock(clock);
    const credentials = { email: "dave@example.org", password: PASSWORD };

    await postTimes(LIMIT.max + 1, async () => await postFrom(app, "192.0.2.9", "/sign-in/email", credentials));

    clock.advance(WINDOW_MS);

    expect((await postFrom(app, "192.0.2.9", "/sign-in/email", credentials)).status).toBe(401);
  });

  test("routes without a limit are never refused", async () => {
    const app = appWithClock(manualClock());
    const responses = await Promise.all(
      Array.from({ length: LIMIT.max * 2 }, async () => await app.request("/auth/get-session")),
    );

    expect(responses.map((response) => response.status)).toEqual(Array.from({ length: LIMIT.max * 2 }, () => 200));
  });

  test("a route mounted after the application is built is limited as its policy says", async () => {
    const app = createAccountsApp(database, {
      now: manualClock().now,
      rateLimits: {},
      accountRateRules: { ...TEST_ACCOUNT_RATE_RULES, join: { perAccount: LIMIT, perIp: LIMIT } },
    });
    const path = `${API_PREFIX}/probes/late`;

    app.openapi(
      defineRoute(
        { access: "account", rate: "join" },
        { method: "get", path, responses: { 204: { description: "Read." } } },
      ),
      (c) => c.body(null, 204),
    );

    const headers = bearer(await signedIn(app, "quinn@example.org"));

    await postTimes(LIMIT.max, async () => await app.request(path, { headers }));

    await expectRateLimited(await app.request(path, { headers }), "60");
  });

  describe("password changes", () => {
    const wrongChange = { currentPassword: "not the password", newPassword: "battery staple" };

    async function changeFrom(app: OpenAPIHono, address: string, token: string): Promise<Response> {
      return await postJson(app, "/auth/change-password", wrongChange, {
        ...bearer(token),
        "x-forwarded-for": address,
      });
    }

    test("beyond the limit of an account answer 429 rate_limited, from any address", async () => {
      const app = passwordChangeApp();
      const token = await signedIn(app, "erin@example.org");
      const other = await signedIn(app, "frank@example.org");

      expect((await changeFrom(app, "192.0.2.31", token)).status).toBe(400);
      expect((await changeFrom(app, "192.0.2.32", token)).status).toBe(400);
      await expectRateLimited(await changeFrom(app, "192.0.2.33", token), "60");
      expect((await changeFrom(app, "192.0.2.34", other)).status).toBe(400);
    });

    test("beyond the limit of an address answer 429 rate_limited, for any account", async () => {
      const app = passwordChangeApp();
      const tokens = await Promise.all(
        ["gina", "hugo", "ines"].map(async (name) => await signedIn(app, `${name}@example.org`)),
      );

      await Promise.all(tokens.map(async (token) => await changeFrom(app, "198.51.100.9", token)));

      await expectRateLimited(await changeFrom(app, "198.51.100.9", tokens[0] ?? ""), "60");
    });

    test("refused by the limit of their account do not count against their address", async () => {
      const app = passwordChangeApp();
      const insistent = await signedIn(app, "jade@example.org");
      const neighbor = await signedIn(app, "karl@example.org");

      await postTimes(PASSWORD_CHANGE_IP_LIMIT.max + 1, async () => await changeFrom(app, "198.51.100.30", insistent));

      expect((await changeFrom(app, "198.51.100.30", neighbor)).status).toBe(400);
    });

    test("from one IPv6 /64 share the limit of an address", async () => {
      const app = passwordChangeApp();
      const tokens = await Promise.all(
        ["nina", "omar", "paul"].map(async (name) => await signedIn(app, `${name}@example.org`)),
      );

      await Promise.all(tokens.map(async (token, index) => await changeFrom(app, `2001:db8:5:5::${index + 1}`, token)));

      await expectRateLimited(await changeFrom(app, "2001:db8:5:5::ff", tokens[0] ?? ""), "60");
    });

    test("without a session answer 401 unauthenticated, and count for no account", async () => {
      const app = passwordChangeApp();
      const responses = await postTimes(
        PASSWORD_CHANGE_IP_LIMIT.max + 1,
        async () => await postJson(app, "/auth/change-password", wrongChange, { "x-forwarded-for": "192.0.2.41" }),
      );

      expect(new Set(responses.map((response) => response.status))).toEqual(new Set([401]));
    });
  });
});
