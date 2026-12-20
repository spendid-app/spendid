import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HASHED_ASSETS_PATH, WEB_CLIENT_INDEX } from "../../src/routes/web-client";
import { temporaryFolder } from "./temporary-folders";

export const INDEX_PAGE = "<!doctype html><title>spendid</title>";

export const ASSET_NAME = "index-Bx3k9f.js";

export const ASSET_CONTENT = "console.log('spendid');";

export const MANIFEST_NAME = "manifest.webmanifest";

/**
 * Writes a build of the web client as Vite lays it out: the index page, hashed assets, and files kept by name.
 *
 * @returns The folder of the build, removed when the run ends.
 */
export function writeWebClientBuild(): string {
  const directory = temporaryFolder("web-client");

  mkdirSync(join(directory, HASHED_ASSETS_PATH));
  writeFileSync(join(directory, WEB_CLIENT_INDEX), INDEX_PAGE);
  writeFileSync(join(directory, HASHED_ASSETS_PATH, ASSET_NAME), ASSET_CONTENT);
  writeFileSync(join(directory, MANIFEST_NAME), "{}");

  return directory;
}
