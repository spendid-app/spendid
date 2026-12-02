import { describe, expect, test } from "bun:test";
import { createApp } from "../src/app";
import { serveOptions } from "../src/server";
import { SSE_HEARTBEAT_MS } from "../src/utils/sse";

const MS_PER_SECOND = 1000;

/** Heartbeat interval of the event streams, below the 60 s read timeout of the reverse proxies. */
const EXPECTED_HEARTBEAT_SECONDS = 25;

describe("SSE_HEARTBEAT_MS", () => {
  test("writes a heartbeat every 25 s", () => {
    expect(SSE_HEARTBEAT_MS).toBe(EXPECTED_HEARTBEAT_SECONDS * MS_PER_SECOND);
  });
});

describe("serveOptions", () => {
  test("gives Bun.serve an idle timeout longer than the SSE heartbeat interval", () => {
    const options = serveOptions(3000, createApp().fetch);

    expect(options.idleTimeout * MS_PER_SECOND).toBeGreaterThan(SSE_HEARTBEAT_MS);
  });

  test("listens on the given port", () => {
    expect(serveOptions(8080, createApp().fetch).port).toBe(8080);
  });
});
