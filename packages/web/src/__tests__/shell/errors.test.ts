import openApi from "@spendid/client/openapi.json";
import { describe, expect, test } from "vitest";
import { ApiError, classifyFailure, failureMessageKey, isTemporary, type ApiFailure } from "../../api/errors";
import enUS from "../../locales/en-US.json";

interface MessageTree {
  [key: string]: string | MessageTree;
}

/** Codes of the error catalogue, as the exported contract lists them. */
const CATALOGUE_CODES: string[] = openApi.components.schemas.ErrorCode.enum;

function messageAt(key: string): string | undefined {
  let node: string | MessageTree | undefined = enUS;

  for (const segment of key.split(".")) {
    node = typeof node === "object" ? node[segment] : undefined;
  }

  return typeof node === "string" ? node : undefined;
}

/** What ofetch throws when it got no response. */
function fetchError(cause: Error): Error {
  const error = new Error("The request got no response.", { cause });
  error.name = "FetchError";

  return error;
}

function responseOf(status: number): Response {
  return new Response(null, { status });
}

describe("failureMessageKey", () => {
  test.each(CATALOGUE_CODES)("gives the code %s a message of its own", (code) => {
    const key = failureMessageKey(classifyFailure({ code, message: "" }, responseOf(400)));

    expect(messageAt(key)).toBeDefined();
    expect(key).not.toBe("errors.unexpected");
  });

  test("gives a code that a later server added the generic message", () => {
    expect(failureMessageKey({ kind: "rejected", code: "code_of_a_later_server" })).toBe("errors.unexpected");
  });

  const GENERAL_FAILURES: ApiFailure[] = [
    { kind: "unreachable" },
    { kind: "outdated" },
    { kind: "sessionLost" },
    { kind: "unexpected" },
  ];

  test.each(GENERAL_FAILURES)("gives the failure $kind a message", (failure) => {
    expect(messageAt(failureMessageKey(failure))).toBeDefined();
  });
});

describe("classifyFailure", () => {
  test("reads a code of the catalogue as a rejection", () => {
    expect(classifyFailure({ code: "forbidden", message: "" }, responseOf(403))).toEqual({
      kind: "rejected",
      code: "forbidden",
    });
  });

  test("reads a missing session as a lost session", () => {
    expect(classifyFailure({ code: "unauthenticated", message: "" }, responseOf(401))).toEqual({
      kind: "sessionLost",
    });
  });

  test("reads a client too old as an outdated version", () => {
    expect(classifyFailure({ code: "client_too_old", message: "" }, responseOf(426))).toEqual({ kind: "outdated" });
  });

  test("reads a failed fetch as an unreachable server", () => {
    expect(classifyFailure(fetchError(new TypeError("Failed to fetch.")), undefined)).toEqual({ kind: "unreachable" });
  });

  test("does not read a cancelled request as an unreachable server", () => {
    const cancelled = new Error("The request was cancelled.");
    cancelled.name = "AbortError";

    expect(classifyFailure(fetchError(cancelled), undefined)).toEqual({ kind: "unexpected" });
  });

  test("reads a request that could not be built as unexpected", () => {
    expect(classifyFailure(new Error("The body is invalid."), undefined)).toEqual({ kind: "unexpected" });
  });

  test.each([502, 503, 504])("reads a status %i without an error body as an unreachable server", (status) => {
    expect(classifyFailure("Bad gateway", responseOf(status))).toEqual({ kind: "unreachable" });
  });

  test("reads another status without an error body as unexpected", () => {
    expect(classifyFailure("Not found", responseOf(404))).toEqual({ kind: "unexpected", status: 404 });
  });

  test("reads a successful response that fails its schema as unexpected", () => {
    expect(classifyFailure(new Error("The response is invalid."), responseOf(200))).toEqual({ kind: "unexpected" });
  });

  test("keeps the failure of an error already classified", () => {
    expect(classifyFailure(new ApiError({ kind: "outdated" }), undefined)).toEqual({ kind: "outdated" });
  });
});

/** Whether a request may succeed later, from what the client got of its answer. */
function isTemporaryAnswer(body: unknown, response: Response | undefined): boolean {
  return isTemporary(new ApiError(classifyFailure(body, response)));
}

describe("isTemporary", () => {
  test.each([408, 429, 500, 502, 503, 504, 530])("tells that a status %i of a proxy may pass", (status) => {
    expect(isTemporaryAnswer("<html></html>", responseOf(status))).toBe(true);
  });

  test.each([400, 403, 404, 413])("tells that a status %i of a proxy would come again", (status) => {
    expect(isTemporaryAnswer("<html></html>", responseOf(status))).toBe(false);
  });

  test.each([
    ["rate_limited", 429, true],
    ["internal_error", 500, true],
    ["forbidden", 403, false],
  ])("reads the code %s of the server", (code, status, expected) => {
    expect(isTemporaryAnswer({ code, message: "" }, responseOf(status))).toBe(expected);
  });

  test("tells that an answer or a request that the client cannot read or build would fail again", () => {
    expect(isTemporaryAnswer(new Error("The response is invalid."), responseOf(200))).toBe(false);
    expect(isTemporaryAnswer(new Error("The body is invalid."), undefined)).toBe(false);
  });
});
