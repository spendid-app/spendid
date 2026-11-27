import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import { DEFAULT_AUTH_RATE_RULES } from "../src/middlewares/auth-rate-limit";
import type { AuthRateRules } from "../src/middlewares/auth-rate-limit";
import { errorBodySchema } from "../src/models/error";
import { RateLimiter } from "../src/utils/rate-limiter";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { ALICE, PASSWORD, createAccountsApp, postJson } from "./accounts";

const START = 1_767_225_600_000;

const WINDOW_MS = 60_000;

const LIMIT = {
  max: 2,
  windowMs: WINDOW_MS,
};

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

    expect(decisions).toEqual([
      { allowed: true },
      { allowed: true },
      {
        allowed: false,
        retryAfterSeconds: 30,
      },
    ]);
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

    expect(limiter.consume("a", LIMIT)).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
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
  "/sign-in/email": {
    perIp: {
      max: 3,
      windowMs: WINDOW_MS,
    },
    perAccount: LIMIT,
  },
  "/sign-up/email": {
    perIp: LIMIT,
    perAccount: LIMIT,
  },
  "/request-password-reset": {
    perIp: LIMIT,
    perAccount: LIMIT,
  },
  "/reset-password": { perIp: LIMIT },
  "/send-verification-email": {
    perIp: LIMIT,
    perAccount: LIMIT,
  },
};

async function postFrom(app: OpenAPIHono, address: string, path: string, body: unknown): Promise<Response> {
  return await postJson(app, `/auth${path}`, body, { "x-forwarded-for": address });
}

/** Sends the same request several times at once; the limiter counts each of them. */
async function postTimes(count: number, send: () => Promise<Response>): Promise<Response[]> {
  return await Promise.all(Array.from({ length: count }, send));
}

async function expectRateLimited(response: Response, retryAfter: string): Promise<void> {
  expect(response.status).toBe(429);
  expect(response.headers.get("retry-after")).toBe(retryAfter);
  expect(errorBodySchema.parse(await response.json()).code).toBe("rate_limited");
}

describe.each(DATABASE_KINDS)("rate limits of authentication on %s", (kind) => {
  let database: TestDatabase;

  function appWithClock(clock: ManualClock): OpenAPIHono {
    return createAccountsApp(database, {
      rateLimits: RULES,
      now: clock.now,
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
    const credentials = {
      email: ALICE.email,
      password: PASSWORD,
    };

    await postFrom(app, "192.0.2.1", "/sign-in/email", credentials);
    await postFrom(app, "192.0.2.2", "/sign-in/email", credentials);
    clock.advance(WINDOW_MS / 4);

    await expectRateLimited(await postFrom(app, "192.0.2.3", "/sign-in/email", credentials), "45");
  });

  test("the account counts by its address whatever its case", async () => {
    const app = appWithClock(manualClock());

    await postFrom(app, "192.0.2.1", "/sign-in/email", {
      email: "Bob@Example.org",
      password: PASSWORD,
    });
    await postFrom(app, "192.0.2.2", "/sign-in/email", {
      email: "bob@example.org",
      password: PASSWORD,
    });

    await expectRateLimited(
      await postFrom(app, "192.0.2.3", "/sign-in/email", {
        email: " BOB@example.org ",
        password: PASSWORD,
      }),
      "60",
    );
  });

  test("sign-in beyond the limit of an address answers 429 rate_limited, for any account", async () => {
    const app = appWithClock(manualClock());

    await Promise.all(
      ["one", "two", "three"].map(
        async (name) =>
          await postFrom(app, "198.51.100.7", "/sign-in/email", {
            email: `${name}@example.org`,
            password: PASSWORD,
          }),
      ),
    );

    await expectRateLimited(
      await postFrom(app, "198.51.100.7", "/sign-in/email", {
        email: "four@example.org",
        password: PASSWORD,
      }),
      "60",
    );
    expect(
      (
        await postFrom(app, "198.51.100.8", "/sign-in/email", {
          email: "four@example.org",
          password: PASSWORD,
        })
      ).status,
    ).not.toBe(429);
  });

  test("sign-up and password reset answer 429 rate_limited beyond their limit", async () => {
    const app = appWithClock(manualClock());
    const signUpBody = {
      email: "carol@example.org",
      password: PASSWORD,
      name: "Carol",
    };
    const resetBody = { email: "carol@example.org" };

    await postTimes(LIMIT.max, async () => await postFrom(app, "203.0.113.1", "/sign-up/email", signUpBody));
    await postTimes(LIMIT.max, async () => await postFrom(app, "203.0.113.1", "/request-password-reset", resetBody));
    await postTimes(
      LIMIT.max,
      async () =>
        await postFrom(app, "203.0.113.1", "/reset-password", {
          token: "unknown",
          newPassword: PASSWORD,
        }),
    );

    await expectRateLimited(await postFrom(app, "203.0.113.1", "/sign-up/email", signUpBody), "60");
    await expectRateLimited(await postFrom(app, "203.0.113.1", "/request-password-reset", resetBody), "60");
    await expectRateLimited(
      await postFrom(app, "203.0.113.1", "/reset-password", {
        token: "unknown",
        newPassword: PASSWORD,
      }),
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
    const credentials = {
      email: "dave@example.org",
      password: PASSWORD,
    };

    await postTimes(LIMIT.max + 1, async () => await postFrom(app, "192.0.2.9", "/sign-in/email", credentials));

    clock.advance(WINDOW_MS);

    expect((await postFrom(app, "192.0.2.9", "/sign-in/email", credentials)).status).not.toBe(429);
  });

  test("routes without a limit are never refused", async () => {
    const app = appWithClock(manualClock());
    const responses = await Promise.all(
      Array.from({ length: LIMIT.max * 2 }, async () => await app.request("/auth/get-session")),
    );

    expect(responses.map((response) => response.status)).not.toContain(429);
  });
});
