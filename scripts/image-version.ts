import { readFileSync } from "node:fs";
import { join } from "node:path";
import { IMAGE_VERSION_FILES, REPO_ROOT, ROOT_MANIFEST_FILE } from "./config";
import { isJsonObject } from "./json";

/** A tag of the image `ghcr.io/spendid-app/spendid`, also as the default of a variable (`${SPENDID_TAG:-x.y.z}`). */
const IMAGE_TAG_PATTERN = /spendid-app\/spendid:(?:\$\{\w+:-)*(?<version>\d+\.\d+\.\d+)/g;

/** A file of the repository at the Git tag of a version, such as `spendid-app/spendid/blob/vx.y.z/docker/…`. */
const REPOSITORY_FILE_PATTERN = /spendid-app\/spendid\/(?:(?:blob|raw|tree)\/)?v(?<version>\d+\.\d+\.\d+)\//g;

/** A tag given to `SPENDID_TAG`, such as `SPENDID_TAG=x.y.z-distroless`. */
const TAG_VARIABLE_PATTERN = /SPENDID_(?:BACKUP_)?TAG=(?<version>\d+\.\d+\.\d+)/g;

/** A version that a file names in an image tag or in a link to the repository. */
export type TaggedVersion = {
  /** Path of the file, relative to the repository root. */
  readonly file: string;
  readonly version: string;
};

/**
 * Lists the versions that the image tags of a text name, and its links to the files of the repository.
 *
 * @param text - Content of a file.
 * @returns Each version, in the order of the text.
 */
export function imageVersionsIn(text: string): string[] {
  return [IMAGE_TAG_PATTERN, REPOSITORY_FILE_PATTERN, TAG_VARIABLE_PATTERN]
    .flatMap((pattern) => Array.from(text.matchAll(pattern)))
    .toSorted((first, second) => first.index - second.index)
    .map((match) => match.groups?.["version"] ?? "");
}

/**
 * Reads the version of the root manifest, the version of the server.
 *
 * @throws {Error} The manifest has no `version` text.
 */
export function readServerVersion(root: string = REPO_ROOT): string {
  const manifest: unknown = JSON.parse(readFileSync(join(root, ROOT_MANIFEST_FILE), "utf8"));
  const version = isJsonObject(manifest) ? manifest["version"] : undefined;

  if (typeof version !== "string") {
    throw new TypeError(`The ${ROOT_MANIFEST_FILE} of the repository root has no version.`);
  }

  return version;
}

/**
 * Lists the image tags and the links to the repository of the files of {@link IMAGE_VERSION_FILES}.
 *
 * @param root - Repository root.
 * @returns Each version named, with its file.
 */
export function readTaggedVersions(root: string = REPO_ROOT): TaggedVersion[] {
  return IMAGE_VERSION_FILES.flatMap((pattern) => Array.from(new Bun.Glob(pattern).scanSync({ cwd: root })))
    .toSorted()
    .flatMap((file) =>
      imageVersionsIn(readFileSync(join(root, file), "utf8")).map((version) => ({
        file: file.replaceAll("\\", "/"),
        version,
      })),
    );
}
