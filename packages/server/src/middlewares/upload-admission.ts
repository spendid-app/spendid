import type { Context, MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { ApiError } from "../utils/errors";
import { createLogger } from "../utils/logger";
import { rateLimitedException } from "../utils/rate-limiter";
import { MS_PER_MINUTE, MS_PER_SECOND } from "../utils/time";
import { DEFAULT_BODY_LIMIT_BYTES } from "./body-limit";
import type { BodyLimitEnv } from "./body-limit";
import type { AccountEnv } from "./session";

const log = createLogger("http");

/** Uploads of an account in progress at once: a client sends its photos one by one, on two devices at most. */
export const MAX_UPLOADS_PER_ACCOUNT = 2;

/** Seconds after which an upload refused for want of a place may be sent again. */
const RETRY_AFTER_SECONDS = 10;

/** Bounds of the uploads in progress, from the reception of their body to their answer. */
export type UploadBounds = {
  /** Uploads in progress at once, all accounts together, each of which keeps its file in memory. */
  readonly maxUploads: number;
  /** Uploads in progress at once for an account, below `maxUploads` so that it leaves places to the others. */
  readonly maxPerAccount: number;
  /** Longest reception of a body, in milliseconds. */
  readonly maxReceptionMs: number;
};

/** The reception lasts at most as long as the web client waits for the answer to an upload. */
const DEFAULT_UPLOAD_BOUNDS: UploadBounds = {
  maxUploads: 16,
  maxPerAccount: MAX_UPLOADS_PER_ACCOUNT,
  maxReceptionMs: 2 * MS_PER_MINUTE,
};

type UploadEnv = AccountEnv & BodyLimitEnv;

/**
 * Admits a bounded number of uploads at once, in the memory of the process.
 *
 * An upload holds a place from before its body is read until its answer, the wait for its re-encoding included. One
 * without a place is refused with 429 `rate_limited` and a `retry-after` header, since holding it would hold its body.
 */
export class UploadAdmission {
  readonly #isUpload: (c: Context) => boolean;
  readonly #bounds: UploadBounds;
  readonly #uploadsByAccount = new Map<string, number>();
  #uploads = 0;

  /** @param isUpload - Tells whether the route of a request receives an upload; the others pass through. */
  constructor(isUpload: (c: Context) => boolean, bounds: UploadBounds = DEFAULT_UPLOAD_BOUNDS) {
    this.#isUpload = isUpload;
    this.#bounds = bounds;
  }

  /** Holds the place of an upload; in front of the rate limit, so that a refusal for want of a place does not count. */
  holdPlace(): MiddlewareHandler<AccountEnv> {
    return createMiddleware<AccountEnv>(async (c, next): Promise<void> => {
      if (!this.#isUpload(c)) {
        await next();

        return;
      }

      const { userId } = c.var.account;

      this.#take(userId);

      try {
        await next();
      } finally {
        this.#free(userId);
      }
    });
  }

  /** Receives the body of an upload in a bounded time; behind the rate limit, in front of any other reader. */
  receiveBody(): MiddlewareHandler<UploadEnv> {
    return createMiddleware<UploadEnv>(async (c, next): Promise<void> => {
      if (this.#isUpload(c)) {
        await receiveWithin(c, this.#bounds.maxReceptionMs);
      }

      await next();
    });
  }

  #take(userId: string): void {
    const ofAccount = this.#uploadsByAccount.get(userId) ?? 0;

    if (this.#uploads >= this.#bounds.maxUploads || ofAccount >= this.#bounds.maxPerAccount) {
      log.debug("An upload is refused: it has no place now.", { userId, uploads: this.#uploads, ofAccount });
      throw rateLimitedException(RETRY_AFTER_SECONDS);
    }

    this.#uploads += 1;
    this.#uploadsByAccount.set(userId, ofAccount + 1);
  }

  #free(userId: string): void {
    const left = (this.#uploadsByAccount.get(userId) ?? 0) - 1;

    this.#uploads -= 1;

    if (left > 0) {
      this.#uploadsByAccount.set(userId, left);
    } else {
      this.#uploadsByAccount.delete(userId);
    }
  }
}

/**
 * Reads the chunks of a body until its end or the cancellation of its reader.
 *
 * @throws {ApiError} `payload_too_large` beyond `maxBytes`, `invalid_request` when the sender went away.
 */
async function readChunks(
  reader: Pick<ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>>, "read">,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer>[]> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let bytes = 0;

  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- The chunks of a stream come one after the other.
    const { done, value } = await reader.read().catch(() => {
      throw new ApiError("invalid_request", "The body was not received in full.");
    });

    if (done) {
      return chunks;
    }

    bytes += value.byteLength;

    if (bytes > maxBytes) {
      throw new ApiError("payload_too_large", `The body is larger than ${maxBytes} bytes.`);
    }

    chunks.push(value);
  }
}

/**
 * Replaces the body of a request with its bytes, once received under the limit of its route.
 *
 * @throws {ApiError} `invalid_request` for a body that takes longer, whose reading then stops; see {@link readChunks}.
 */
async function receiveWithin(c: Context<UploadEnv>, maxDurationMs: number): Promise<void> {
  const reader = c.req.raw.body?.getReader();

  if (reader === undefined) {
    return;
  }

  let expired = false;
  const timer = setTimeout(() => {
    expired = true;
    // The cancellation ends the pending read; a body that broke meanwhile already fails that read.
    reader.cancel().catch(() => undefined);
  }, maxDurationMs);

  try {
    const chunks = await readChunks(reader, c.var.bodyLimit ?? DEFAULT_BODY_LIMIT_BYTES);

    if (expired) {
      throw new ApiError(
        "invalid_request",
        `The body was not received within ${maxDurationMs / MS_PER_SECOND} seconds.`,
      );
    }

    c.req.raw = new Request(c.req.raw, { method: c.req.method, body: new Blob(chunks) });
    // The body is counted: the check of the other routes, further down, has nothing left to count.
    c.set("bodyLimit", undefined);
  } finally {
    clearTimeout(timer);
  }
}
