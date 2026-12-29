import { describe, expect, test } from "bun:test";
import { createOfflineApp } from "../support/accounts";
import { serveOptions } from "../../src/server";
import { SSE_HEARTBEAT_MS } from "../../src/services/events/sse";

const MS_PER_SECOND = 1000;

/** Heartbeat interval of the event streams, below the 60 s read timeout of the reverse proxies. */
describe("serveOptions", () => {
  test("gives Bun.serve an idle timeout longer than the SSE heartbeat interval", () => {
    const options = serveOptions(3000, createOfflineApp().fetch);

    expect(options.idleTimeout * MS_PER_SECOND).toBeGreaterThan(SSE_HEARTBEAT_MS);
  });

  test("listens on the given port", () => {
    expect(serveOptions(8080, createOfflineApp().fetch).port).toBe(8080);
  });
});
