import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { handleError } from "../../src/middlewares/errors";
import { ImportAdmission } from "../../src/middlewares/import-admission";
import type { ReceptionBounds } from "../../src/middlewares/import-admission";
import type { AccountEnv } from "../../src/middlewares/session";
import { errorCode } from "../support/error-body";
import { expectRateLimited } from "../support/rate-limited";

const PATH = "/imports";

/** Header that names the account of a request, in place of a session. */
const ACCOUNT_HEADER = "x-test-account";

const BOUNDS: ReceptionBounds = { maxReceptions: 2, maxDurationMs: 60_000 };

/** Request whose body stays open until the test ends it. */
type PendingImport = {
  readonly response: Promise<Response>;
  readonly end: () => Promise<void>;
};

/** Answers the body it received, once `processed` resolves. */
function appWith(bounds: ReceptionBounds, processed: Promise<void> = Promise.resolve()): Hono<AccountEnv> {
  const admission = new ImportAdmission(bounds);
  const app = new Hono<AccountEnv>();

  app.use(async (c, next) => {
    c.set("account", { userId: c.req.header(ACCOUNT_HEADER) ?? "", sessionId: "session" });
    await next();
  });
  app.post(PATH, admission.refuseWithoutPlace(), admission.receiveThenProcess(), async (c) => {
    await processed;

    return c.text(await c.req.text());
  });
  app.onError(handleError);

  return app;
}

async function send(
  app: Hono<AccountEnv>,
  account: string,
  body: string | ReadableStream<Uint8Array> = "whole",
): Promise<Response> {
  return await app.request(PATH, { method: "POST", headers: { [ACCOUNT_HEADER]: account }, body, duplex: "half" });
}

/** Sends the start of a body, and returns once the server reads it. */
async function sendStart(app: Hono<AccountEnv>, account: string): Promise<PendingImport> {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const response = send(app, account, readable);

  await writer.write(new TextEncoder().encode("start"));

  return { response, end: async () => await writer.close() };
}

describe("the admission of the imports", () => {
  test("lets an account import while the body of another one is pending, and refuses a second one of the same", async () => {
    const app = appWith(BOUNDS);
    const pending = await sendStart(app, "slow");

    await expectRateLimited(await send(app, "slow"));
    expect((await send(app, "other")).status).toBe(200);

    await pending.end();

    expect(await (await pending.response).text()).toBe("start");
    expect((await send(app, "slow")).status).toBe(200);
  });

  test("receives a bounded number of bodies at once", async () => {
    const app = appWith(BOUNDS);
    const pending = [await sendStart(app, "first"), await sendStart(app, "second")];

    await expectRateLimited(await send(app, "third"));

    await pending[0]?.end();
    await pending[0]?.response;

    expect((await send(app, "third")).status).toBe(200);

    await pending[1]?.end();
  });

  test("gives up a body that takes too long, and frees its place", async () => {
    const app = appWith({ maxReceptions: 1, maxDurationMs: 20 });
    const pending = await sendStart(app, "slow");
    const response = await pending.response;

    expect([response.status, await errorCode(response)]).toEqual([400, "invalid_request"]);
    expect((await send(app, "other")).status).toBe(200);
  });

  test("processes one import at a time, and refuses one received meanwhile", async () => {
    const processed = Promise.withResolvers<void>();
    const app = appWith(BOUNDS, processed.promise);
    const pending = await sendStart(app, "late");
    const first = send(app, "first");

    await Bun.sleep(0);
    await expectRateLimited(await send(app, "third"));
    await pending.end();
    await expectRateLimited(await pending.response);

    processed.resolve();

    expect((await first).status).toBe(200);
    expect((await send(app, "late")).status).toBe(200);
  });
});
