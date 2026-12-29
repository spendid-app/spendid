import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { handleError } from "../../src/middlewares/errors";
import type { AccountEnv } from "../../src/middlewares/session";
import { UploadAdmission } from "../../src/middlewares/upload-admission";
import type { UploadBounds } from "../../src/middlewares/upload-admission";
import { errorCode } from "../support/error-body";
import { expectRateLimited } from "../support/rate-limited";

const PATH = "/uploads";

/** Header that names the account of a request, in place of a session. */
const ACCOUNT_HEADER = "x-test-account";

const BOUNDS: UploadBounds = { maxUploads: 2, maxPerAccount: 1, maxReceptionMs: 60_000 };

/** Upload whose body stays open until the test ends or breaks it. */
type PendingUpload = {
  readonly response: Promise<Response>;
  readonly end: () => Promise<void>;
  readonly abandon: () => Promise<void>;
};

/** Answers the body it received. */
function appWith(bounds: UploadBounds): Hono<AccountEnv> {
  const admission = new UploadAdmission(() => true, bounds);
  const app = new Hono<AccountEnv>();

  app.use(async (c, next) => {
    c.set("account", { userId: c.req.header(ACCOUNT_HEADER) ?? "", sessionId: "session" });
    await next();
  });
  app.post(PATH, admission.holdPlace(), admission.receiveBody(), async (c) => c.text(await c.req.text()));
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
async function sendStart(app: Hono<AccountEnv>, account: string): Promise<PendingUpload> {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const response = send(app, account, readable);

  await writer.write(new TextEncoder().encode("start"));

  return {
    response,
    end: async () => {
      await writer.close();
    },
    abandon: async () => {
      await writer.abort(new Error("The connection is closed."));
    },
  };
}

describe("the admission of the uploads", () => {
  test("lets an account upload while another one is slow, and refuses one more of the slow account", async () => {
    const app = appWith(BOUNDS);
    const pending = await sendStart(app, "slow");

    await expectRateLimited(await send(app, "slow"));
    expect((await send(app, "other")).status).toBe(200);

    await pending.end();

    expect(await (await pending.response).text()).toBe("start");
    expect((await send(app, "slow")).status).toBe(200);
  });

  test("refuses an upload beyond the bound of the server without reading its body", async () => {
    const app = appWith(BOUNDS);
    const pending = [await sendStart(app, "first"), await sendStart(app, "second")];
    let pulled = false;
    const body = new ReadableStream<Uint8Array>(
      {
        pull: (controller): void => {
          pulled = true;
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );

    await expectRateLimited(await send(app, "third", body));
    expect(pulled).toBe(false);

    await Promise.all(pending.map(async ({ end }) => await end()));
    await Promise.all(pending.map(async ({ response }) => await response));

    expect((await send(app, "third")).status).toBe(200);
  });

  test("gives up a body that takes too long, stops reading it and frees its place", async () => {
    const app = appWith({ ...BOUNDS, maxUploads: 1, maxReceptionMs: 20 });
    let cancelled = false;
    const endless = new ReadableStream<Uint8Array>({
      cancel: (): void => {
        cancelled = true;
      },
    });
    const response = await send(app, "slow", endless);

    expect([response.status, await errorCode(response)]).toEqual([400, "invalid_request"]);
    expect(cancelled).toBe(true);
    expect((await send(app, "other")).status).toBe(200);
  });

  test("frees the place of an upload whose sender goes away", async () => {
    const app = appWith({ ...BOUNDS, maxUploads: 1 });
    const pending = await sendStart(app, "gone");

    await pending.abandon();

    const response = await pending.response;

    expect([response.status, await errorCode(response)]).toEqual([400, "invalid_request"]);
    expect((await send(app, "other")).status).toBe(200);
  });
});
