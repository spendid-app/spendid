import type { OpenAPIHono } from "@hono/zod-openapi";
import { groupChangedSchema } from "../src/models/events";
import type { GroupChanged } from "../src/models/events";
import { API_PREFIX } from "../src/utils/openapi";
import { GROUP_CHANGED_EVENT } from "../src/utils/sse";
import { bearer } from "./accounts";

/** Path of the event stream, with the prefix of the versioned API. */
export const EVENTS_URL = `${API_PREFIX}/events`;

/** Longest wait for the next message of a stream before a test fails. */
const MESSAGE_DEADLINE_MS = 5000;

/** Separator of two messages of an event stream. */
const MESSAGE_SEPARATOR = "\n\n";

/** One message of an event stream: an event with its fields, or a comment. */
export type StreamMessage = {
  readonly event: string | undefined;
  readonly data: string | undefined;
  readonly retry: number | undefined;
  readonly comment: string | undefined;
};

function parseMessage(block: string): StreamMessage {
  const fields = new Map<string, string>();

  for (const line of block.split("\n")) {
    const separator = line.indexOf(": ");

    fields.set(line.slice(0, separator), line.slice(separator + 2));
  }

  const retry = fields.get("retry");

  return {
    event: fields.get("event"),
    data: fields.get("data"),
    retry: retry === undefined ? undefined : Number(retry),
    comment: fields.get(""),
  };
}

/** Reads the messages of an event stream one at a time. */
export class EventStreamReader {
  readonly #chunks: AsyncIterator<Uint8Array>;
  readonly #decoder = new TextDecoder();
  #buffer = "";

  /**
   * @param response - Response of the event stream, whose body is read.
   */
  constructor(response: Response) {
    if (response.body === null) {
      throw new Error("The event stream has no body.");
    }

    this.#chunks = response.body[Symbol.asyncIterator]();
  }

  /**
   * Waits for the next message of the stream.
   *
   * @param deadlineMs - Longest wait.
   * @returns The message.
   * @throws {Error} When no message comes in time, or the stream ends.
   */
  async next(deadlineMs: number = MESSAGE_DEADLINE_MS): Promise<StreamMessage> {
    const timer = Promise.withResolvers<never>();
    const timeout = setTimeout(() => {
      timer.reject(new Error(`No message came on the event stream within ${deadlineMs} ms.`));
    }, deadlineMs);

    try {
      return await Promise.race([this.#nextMessage(), timer.promise]);
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Waits for the next `group-changed` event, skipping heartbeats.
   *
   * @returns The data of the event, parsed by its schema.
   */
  async nextGroupChange(): Promise<GroupChanged> {
    const message = await this.next();

    if (message.event !== GROUP_CHANGED_EVENT) {
      return await this.nextGroupChange();
    }

    return groupChangedSchema.parse(JSON.parse(message.data ?? ""));
  }

  /** Closes the stream, as a client that goes away. */
  async close(): Promise<void> {
    await this.#chunks.return?.();
  }

  async #nextMessage(): Promise<StreamMessage> {
    const end = this.#buffer.indexOf(MESSAGE_SEPARATOR);

    if (end !== -1) {
      const block = this.#buffer.slice(0, end);

      this.#buffer = this.#buffer.slice(end + MESSAGE_SEPARATOR.length);

      return parseMessage(block);
    }

    const { done, value } = await this.#chunks.next();

    if (done === true) {
      throw new Error("The event stream ended.");
    }

    this.#buffer += this.#decoder.decode(value, { stream: true });

    return await this.#nextMessage();
  }
}

/**
 * Opens the event stream of an account.
 *
 * @param app - Application to call.
 * @param token - Token of the session of the account.
 * @returns The response, whose body stays open until it is closed.
 */
export async function openEvents(app: OpenAPIHono, token: string): Promise<Response> {
  return await app.request(EVENTS_URL, { headers: bearer(token) });
}

/**
 * Opens the event stream of an account and reads its first event, so that the stream is registered.
 *
 * @param app - Application to call.
 * @param token - Token of the session of the account.
 * @returns The reader, past the `ready` event.
 */
export async function subscribe(app: OpenAPIHono, token: string): Promise<EventStreamReader> {
  const reader = new EventStreamReader(await openEvents(app, token));

  await reader.next();

  return reader;
}
