import { describe, expect, test } from "bun:test";
import { BYTES_PER_MIB, DEFAULT_SERVER_LIMITS } from "@spendid/shared";
import { createOfflineApp } from "./accounts";
import { DEFAULT_BODY_LIMIT_BYTES } from "../src/middlewares/body-limit";
import { maxGroupImportBytes } from "../src/models/group-import-size";
import { serveOptions } from "../src/server";
import { SSE_HEARTBEAT_MS } from "../src/utils/sse";

const MS_PER_SECOND = 1000;

/** Largest body that Bun reads when it is given no limit. */
const BUN_DEFAULT_MAX_BODY_BYTES = 128 * BYTES_PER_MIB;

/** Heartbeat interval of the event streams, below the 60 s read timeout of the reverse proxies. */
const EXPECTED_HEARTBEAT_SECONDS = 25;

describe("SSE_HEARTBEAT_MS", () => {
  test("writes a heartbeat every 25 s", () => {
    expect(SSE_HEARTBEAT_MS).toBe(EXPECTED_HEARTBEAT_SECONDS * MS_PER_SECOND);
  });
});

describe("serveOptions", () => {
  test("gives Bun.serve an idle timeout longer than the SSE heartbeat interval", () => {
    const options = serveOptions(3000, createOfflineApp().fetch, DEFAULT_SERVER_LIMITS);

    expect(options.idleTimeout * MS_PER_SECOND).toBeGreaterThan(SSE_HEARTBEAT_MS);
  });

  test("listens on the given port", () => {
    expect(serveOptions(8080, createOfflineApp().fetch, DEFAULT_SERVER_LIMITS).port).toBe(8080);
  });

  test("lets Bun read the largest body of a route, the import of a group with the default limits, and no more", () => {
    expect(maxGroupImportBytes(DEFAULT_SERVER_LIMITS)).toBeGreaterThan(BUN_DEFAULT_MAX_BODY_BYTES);
    expect(serveOptions(3000, createOfflineApp().fetch, DEFAULT_SERVER_LIMITS).maxRequestBodySize).toBe(
      maxGroupImportBytes(DEFAULT_SERVER_LIMITS),
    );
  });

  test("lowers the body limit of Bun below its default when the limits make every route smaller", () => {
    const small = {
      ...DEFAULT_SERVER_LIMITS,
      participantsPerGroup: 2,
      expensesPerGroup: 2,
    };
    const { maxRequestBodySize } = serveOptions(3000, createOfflineApp().fetch, small);

    expect(maxRequestBodySize).toBeLessThan(BUN_DEFAULT_MAX_BODY_BYTES);
    expect(maxRequestBodySize).toBeGreaterThan(Math.max(DEFAULT_BODY_LIMIT_BYTES, small.photoBytes));
  });
});
