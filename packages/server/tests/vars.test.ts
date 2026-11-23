import { describe, expect, test } from "bun:test";
import { DEFAULT_PORT, readVars } from "../src/utils/vars";

describe("readVars", () => {
  test("uses the default port when PORT is not set", () => {
    expect(readVars({}).PORT).toBe(DEFAULT_PORT);
  });

  test("reads PORT as a number", () => {
    expect(readVars({ PORT: "8080" }).PORT).toBe(8080);
  });

  test("refuses a PORT that is not a valid port number", () => {
    expect(() => readVars({ PORT: "not-a-port" })).toThrow();
    expect(() => readVars({ PORT: "70000" })).toThrow();
  });
});
