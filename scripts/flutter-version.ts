import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FVM_CONFIG_FILE, REPO_ROOT, ROOT_PUBSPEC_FILE } from "./config";
import { isJsonObject } from "./json";

/**
 * Reads the Flutter version that fvm pins for the Dart packages.
 *
 * @param root - Repository root.
 * @throws {TypeError} The fvm configuration has no `flutter` text.
 */
export function readFvmFlutterVersion(root: string = REPO_ROOT): string {
  const config: unknown = JSON.parse(readFileSync(join(root, FVM_CONFIG_FILE), "utf8"));
  const version = isJsonObject(config) ? config["flutter"] : undefined;

  if (typeof version !== "string") {
    throw new TypeError(`The ${FVM_CONFIG_FILE} of the repository root has no flutter version.`);
  }

  return version;
}

/**
 * Reads the Flutter constraint of the workspace pubspec, from which Dependabot picks the SDK it resolves with.
 *
 * @param root - Repository root.
 * @returns The constraint, or undefined when the pubspec sets none.
 */
export function readPubspecFlutterConstraint(root: string = REPO_ROOT): string | undefined {
  const pubspec: unknown = Bun.YAML.parse(readFileSync(join(root, ROOT_PUBSPEC_FILE), "utf8"));
  const environment = isJsonObject(pubspec) ? pubspec["environment"] : undefined;
  const constraint = isJsonObject(environment) ? environment["flutter"] : undefined;

  return typeof constraint === "string" ? constraint : undefined;
}
