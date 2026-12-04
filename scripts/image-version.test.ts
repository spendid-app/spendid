import { describe, expect, test } from "bun:test";
import { imageVersionsIn, readServerVersion, readTaggedVersions } from "./image-version";

describe("imageVersionsIn", () => {
  test("finds the version of an image tag, of a Compose default and of a SPENDID_TAG value", () => {
    const text = [
      "docker build --tag ghcr.io/spendid-app/spendid:1.2.3 .",
      "image: ghcr.io/spendid-app/spendid:${SPENDID_BACKUP_TAG:-${SPENDID_TAG:-1.2.4}}",
      "Start it with `SPENDID_TAG=1.2.5-distroless`.",
      "postgres:18.1 and ghcr.io/other/spendid:9.9.9 are other images.",
    ].join("\n");

    expect(imageVersionsIn(text)).toEqual(["1.2.3", "1.2.4", "1.2.5"]);
  });
});

describe("image tags of the repository", () => {
  test("name the version of the root package.json, the version the server reports", () => {
    const version = readServerVersion();
    const tagged = readTaggedVersions();

    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(tagged.filter((entry) => entry.version !== version)).toEqual([]);
    expect(tagged.map((entry) => entry.file)).toEqual(
      expect.arrayContaining(["README.md", "docker/compose.minimal.yaml", "docker/compose.yaml"]),
    );
  });
});
