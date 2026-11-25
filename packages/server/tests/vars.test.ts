import { describe, expect, test } from "bun:test";
import { DEFAULT_PORT, DEFAULT_TEST_DATABASE_URL, readTestVars, readVars } from "../src/utils/vars";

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

describe("readTestVars", () => {
  test("uses the default test database when TEST_DATABASE_URL is not set", () => {
    expect(readTestVars({}).TEST_DATABASE_URL).toBe(DEFAULT_TEST_DATABASE_URL);
  });

  test("refuses a database whose name does not end with _test", () => {
    expect(() => readTestVars({ TEST_DATABASE_URL: "postgres://localhost:5433/spendid" })).toThrow();
  });

  test("refuses a database that is not PostgreSQL", () => {
    expect(() => readTestVars({ TEST_DATABASE_URL: "mysql://localhost:5433/spendid_test" })).toThrow();
  });

  test("leaves the browser push test off when PUSH_BROWSER_TEST is not set", () => {
    expect(readTestVars({}).PUSH_BROWSER_TEST).toBe(false);
  });

  test("reads PUSH_BROWSER_TEST as a boolean", () => {
    expect(readTestVars({ PUSH_BROWSER_TEST: "1" }).PUSH_BROWSER_TEST).toBe(true);
    expect(readTestVars({ PUSH_BROWSER_TEST: "false" }).PUSH_BROWSER_TEST).toBe(false);
  });

  test("refuses a PUSH_BROWSER_TEST that is not a boolean", () => {
    expect(() => readTestVars({ PUSH_BROWSER_TEST: "maybe" })).toThrow();
  });
});
