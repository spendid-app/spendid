import { describe, expect, test } from "bun:test";
import { readFvmFlutterVersion, readPubspecFlutterConstraint } from "./flutter-version";

describe("Flutter version of the repository", () => {
  test("is pinned in the workspace pubspec, so that Dependabot resolves with the SDK of .fvmrc", () => {
    const version = readFvmFlutterVersion();

    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(readPubspecFlutterConstraint()).toBe(version);
  });
});
