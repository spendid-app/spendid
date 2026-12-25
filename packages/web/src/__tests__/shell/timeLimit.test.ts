import { getProfile, replaceAvatar } from "@spendid/client";
import { delay, http, HttpResponse, type HttpResponseResolver } from "msw";
import { describe, expect, test, vi } from "vitest";
import { AuthError, requestPasswordReset } from "../../api/auth";
import { ApiError } from "../../api/errors";
import { AUTH_BASE_PATH, REQUEST_TIMEOUT_MS, UPLOAD_TIMEOUT_MS } from "../../config/api";
import { API_URL, useMockedApi } from "../support/api";
import { useNodeFiles } from "../support/files";
import { useHeldTimeLimits } from "../support/timeLimits";

const server = useMockedApi();

const PROFILE_URL = `${API_URL}/users/me`;
const RESET_URL = new URL(`${AUTH_BASE_PATH}/request-password-reset`, window.location.origin).href;
const UNREACHABLE = new ApiError({ kind: "unreachable" });

/** A server that gets a request and never answers it. */
interface SilentServer {
  resolver: HttpResponseResolver;
  received: Promise<void>;
}

function silentServer(): SilentServer {
  const received = Promise.withResolvers<void>();

  return {
    received: received.promise,
    resolver: async (): Promise<undefined> => {
      received.resolve();
      await delay("infinite");
    },
  };
}

describe("a request without an answer", () => {
  test("counts as an unreachable server once its time limit passes", async () => {
    const pass = useHeldTimeLimits();
    const { resolver, received } = silentServer();
    server.use(http.get(PROFILE_URL, resolver));
    const read = getProfile({ throwOnError: true });
    await received;

    pass(REQUEST_TIMEOUT_MS);

    await expect(read).rejects.toEqual(UNREACHABLE);
  });

  test("counts as an unreachable server when the answer stops on its way", async () => {
    const pass = useHeldTimeLimits();
    const started = Promise.withResolvers<void>();
    server.use(
      http.get(PROFILE_URL, () => {
        const body = new ReadableStream<Uint8Array>(
          {
            pull(controller): void {
              controller.enqueue(new TextEncoder().encode('{"id":'));
              started.resolve();
            },
          },
          { highWaterMark: 0 },
        );

        return new HttpResponse(body, { headers: { "content-type": "application/json" } });
      }),
    );
    const read = getProfile({ throwOnError: true });
    await started.promise;

    pass(REQUEST_TIMEOUT_MS);

    await expect(read).rejects.toEqual(UNREACHABLE);
  });

  test("counts as an unreachable server for the authentication routes too", async () => {
    const pass = useHeldTimeLimits();
    const { resolver, received } = silentServer();
    server.use(http.post(RESET_URL, resolver));
    const asked = requestPasswordReset("ana@example.org", new URL("/reset-password", window.location.origin).href);
    await received;

    pass(REQUEST_TIMEOUT_MS);

    await expect(asked).rejects.toEqual(new AuthError("unreachable"));
  });

  test("counts the same in a browser without AbortSignal.any, which the build targets include", async () => {
    vi.spyOn(AbortSignal, "any").mockImplementation(() => {
      throw new TypeError("AbortSignal.any is not a function.");
    });
    const pass = useHeldTimeLimits();
    const { resolver, received } = silentServer();
    server.use(http.get(PROFILE_URL, resolver));
    const read = getProfile({ throwOnError: true });
    await Promise.race([received, read]);

    pass(REQUEST_TIMEOUT_MS);

    await expect(read).rejects.toEqual(UNREACHABLE);
  });

  test("rejects with the reason of its caller when it is cancelled", async () => {
    useHeldTimeLimits();
    const { resolver, received } = silentServer();
    server.use(http.get(PROFILE_URL, resolver));
    const cancellation = new AbortController();
    const reason = new Error("The page was left.");
    const read = getProfile({ signal: cancellation.signal, throwOnError: true });
    await received;

    cancellation.abort(reason);

    await expect(read).rejects.toBe(reason);
  });
});

describe("a request that sends a photo", () => {
  useNodeFiles();

  test("may take longer than the others", async () => {
    const pass = useHeldTimeLimits();
    const { resolver, received } = silentServer();
    server.use(http.put(`${PROFILE_URL}/avatar`, resolver));
    let settled = false;
    const sent = replaceAvatar({
      body: { file: new File(["photo"], "photo.png", { type: "image/png" }) },
      requestValidator: undefined,
      throwOnError: true,
    }).finally(() => {
      settled = true;
    });
    await received;

    pass(REQUEST_TIMEOUT_MS);
    await delay(0);
    expect(settled).toBe(false);
    pass(UPLOAD_TIMEOUT_MS);

    await expect(sent).rejects.toEqual(UNREACHABLE);
  });
});
