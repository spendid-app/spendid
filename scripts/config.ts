import { resolve } from "node:path";

/** Repository root, resolved from the location of this file. */
export const REPO_ROOT: string = resolve(import.meta.dir, "..");

/** Directories (relative to the repository root) scanned recursively for Markdown files. */
export const MARKDOWN_DIRECTORIES: readonly string[] = ["docs"];

/** Markdown files (relative to the repository root) scanned individually when they exist. */
export const MARKDOWN_ROOT_FILES: readonly string[] = ["README.md", "AGENTS.md"];

/** Extension of the files parsed for links and anchors. */
export const MARKDOWN_EXTENSION = ".md";

/**
 * Markdown files (relative to the repository root, forward slashes) that are not checked.
 * The ADR template holds placeholder links (`NNNN-title.md`) that are meant to be filled in.
 */
export const MARKDOWN_IGNORED_FILES: readonly string[] = ["docs/dev/decisions/0000-template.md"];

/** ISO 4217 "list one" (current currencies and funds) published by the SIX Group, the maintenance agency. */
export const ISO_4217_LIST_URL =
  "https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml";

/** Maximum time, in milliseconds, to wait for the ISO 4217 list before giving up. */
export const ISO_4217_FETCH_TIMEOUT_MS = 30_000;
