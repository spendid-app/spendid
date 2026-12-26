import { afterEach, describe, expect, test } from "bun:test";

import { ACCOUNT_EXISTS_CODE, SIGN_UP_ROUTE } from "./config";
import { devAccount, parseSeedArguments, seedAccount } from "./dev-accounts";

type SignUpServer = {
  readonly url: URL;
  /** Bodies of the sign-ups received, in order. */
  readonly received: unknown[];
};

const CREATED = { token: "token", user: {} };

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) {
    await cleanup();
  }
});

/** Starts a server that gives these answers to the sign-ups, one each. */
function startSignUpServer(...answers: Response[]): SignUpServer {
  const received: unknown[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    routes: {
      [SIGN_UP_ROUTE]: {
        POST: async (request) => {
          received.push(await request.json());

          return answers.shift() ?? new Response("No answer is left.", { status: 500 });
        },
      },
    },
  });

  cleanups.push(async () => await server.stop(true));

  return { url: new URL(`http://127.0.0.1:${server.port}`), received };
}

describe("devAccount", () => {
  test("follows the pattern of the development accounts", () => {
    expect(devAccount(1)).toEqual({ name: "Dev 1", email: "dev-1@example.com", password: "spendid-dev-1" });
    expect(devAccount(12)).toEqual({ name: "Dev 12", email: "dev-12@example.com", password: "spendid-dev-12" });
  });
});

describe("parseSeedArguments", () => {
  test.each(["http://localhost:3100", "http://127.0.0.1:3100", "http://[::1]:3100"])("accepts %s", (address) => {
    expect(parseSeedArguments([address])).toEqual({ server: new URL(address), count: 3 });
  });

  test("reads the number of accounts", () => {
    expect(parseSeedArguments(["http://localhost:3100", "8"]).count).toBe(8);
  });

  test.each([
    "https://spendid.example.com",
    "http://localhost.example.com",
    "http://localhost@example.com",
    "http://192.168.1.10:3000",
  ])("refuses %s, which is not this machine", (address) => {
    expect(() => parseSeedArguments([address])).toThrow("the server must be on this machine");
  });

  test("refuses a missing or malformed URL", () => {
    expect(() => parseSeedArguments([])).toThrow("Give the URL of the server");
    expect(() => parseSeedArguments(["3100"])).toThrow("Give the URL of the server");
  });

  test.each(["0", "-1", "1.5", "many"])("refuses %s as a number of accounts", (count) => {
    expect(() => parseSeedArguments(["http://localhost:3100", count])).toThrow("must be a positive integer");
  });
});

describe("seedAccount", () => {
  test("signs the account up", async () => {
    const server = startSignUpServer(Response.json(CREATED));

    expect(await seedAccount(server.url, devAccount(1))).toBe("created");
    expect(server.received).toEqual([devAccount(1)]);
  });

  test("accepts an account that already exists", async () => {
    const server = startSignUpServer(Response.json({ code: ACCOUNT_EXISTS_CODE }, { status: 422 }));

    expect(await seedAccount(server.url, devAccount(1))).toBe("already there");
  });

  test("fails on a server that sends e-mails, whose accounts could not sign in", async () => {
    const server = startSignUpServer(Response.json({ token: null, user: {} }));
    const failure = await seedAccount(server.url, devAccount(1)).catch((error: unknown) => error);

    expect(String(failure)).toContain("This server sends e-mails: use one without SMTP.");
  });

  test("waits as long as the server asks, then sends the sign-up again", async () => {
    const server = startSignUpServer(
      new Response(null, { status: 429, headers: { "retry-after": "42" } }),
      Response.json(CREATED),
    );
    const waits: number[] = [];

    const outcome = await seedAccount(server.url, devAccount(6), async (milliseconds) => {
      waits.push(milliseconds);
    });

    expect(outcome).toBe("created");
    expect(waits).toEqual([42_000]);
    expect(server.received).toEqual([devAccount(6), devAccount(6)]);
  });

  test("fails with the answer of a server that refuses the account", async () => {
    const server = startSignUpServer(Response.json({ code: "forbidden" }, { status: 403 }));
    const failure = await seedAccount(server.url, devAccount(1)).catch((error: unknown) => error);

    expect(String(failure)).toContain('dev-1@example.com answered 403: {"code":"forbidden"}');
  });

  test("does not follow a redirection to another server", async () => {
    const other = startSignUpServer(Response.json(CREATED));
    const server = startSignUpServer(Response.redirect(new URL(SIGN_UP_ROUTE, other.url).href, 307));
    const failure = await seedAccount(server.url, devAccount(1)).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect(other.received).toEqual([]);
  });
});
