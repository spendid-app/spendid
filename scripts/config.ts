import { resolve } from "node:path";

/** Repository root, resolved from the location of this file. */
export const REPO_ROOT: string = resolve(import.meta.dir, "..");

/** Directories (relative to the repository root) scanned recursively for Markdown files. */
export const MARKDOWN_DIRECTORIES: readonly string[] = ["docs"];

/** Markdown files (relative to the repository root) scanned individually when they exist. */
export const MARKDOWN_ROOT_FILES: readonly string[] = ["README.md", "AGENTS.md"];

/** Extension of the files parsed for links and anchors. */
export const MARKDOWN_EXTENSION = ".md";
