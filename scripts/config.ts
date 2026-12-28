import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Repository root, resolved from the location of this file.
 *
 * Built from `import.meta.url` rather than a Bun API so that the oxlint plugin can import this module from Node.js.
 */
export const REPO_ROOT: string = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Glob patterns (relative to the repository root) of the hand-written Markdown files whose links are checked. */
export const MARKDOWN_PATTERNS: readonly string[] = [
  "*.md",
  "docs/**/*.md",
  "packages/*/*.md",
  ".github/*.md",
  ".claude/skills/*/SKILL.md",
];

/** Extension of the files parsed for links and anchors. */
export const MARKDOWN_EXTENSION = ".md";

/**
 * Markdown files (relative to the repository root, forward slashes) that are not checked.
 *
 * The ADR template holds placeholder links (`NNNN-title.md`) that are meant to be filled in.
 */
export const MARKDOWN_IGNORED_FILES: readonly string[] = ["docs/dev/decisions/0000-template.md"];

/** ISO 4217 "list one" (current currencies and funds) published by the SIX Group, the maintenance agency. */
export const ISO_4217_LIST_URL =
  "https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml";

/** JSON table of the ISO 4217 currencies shared with the Dart packages, compared with the official list. */
export const CURRENCIES_FIXTURE_FILE: string = resolve(REPO_ROOT, "packages/fixtures/currencies.json");

/** Maximum time, in milliseconds, to wait for the ISO 4217 list before giving up. */
export const ISO_4217_FETCH_TIMEOUT_MS = 30_000;

/** Maximum length, in characters, of the summary line of a JSDoc, DartDoc or block comment. */
export const COMMENT_SUMMARY_MAX_LENGTH = 120;

/** Directories (relative to the repository root) scanned recursively for Dart files. */
export const DART_DIRECTORIES: readonly string[] = ["packages/client_dart", "packages/core_dart", "packages/mobile"];

/**
 * Directory names skipped while scanning for Dart files: tool caches, build outputs, native projects and generated code.
 */
export const DART_IGNORED_DIRECTORIES: readonly string[] = [".dart_tool", "build", "android", "generated"];

/** Extension of the Dart files whose doc comments are checked. */
export const DART_EXTENSION = ".dart";

/** File name suffixes of generated Dart files, never checked. */
export const DART_GENERATED_SUFFIXES: readonly string[] = [".g.dart", ".freezed.dart", ".mocks.dart"];

/** Directory of the architecture decision records, relative to the repository root. */
export const ADR_DIRECTORY = "docs/dev/decisions";

/** Directory of the design documents that code comments must not cite, relative to the repository root. */
export const PLAN_DIRECTORY = "docs/dev/plan";

/** Design document names too common to be a reference on their own: every package has its own README. */
export const PLAN_REFERENCE_IGNORED_FILES: readonly string[] = ["README.md"];

/**
 * Phrases and numbers that cite the design documents or a decision record in a comment.
 *
 * The paths of {@link PLAN_DIRECTORY} and {@link ADR_DIRECTORY} and the names of the files of the first one are
 * references too, without being listed here.
 */
export const PLAN_REFERENCE_PATTERNS: readonly RegExp[] = [
  /\b(?:the|design) plan\b/i,
  /\bplan's\b/i,
  /\bADR[ -]?\d+\b/i,
  /\b\d{4}-[a-z0-9]+(?:-[a-z0-9]+)*\.md\b/,
];

/** File name of the ADR template, which sets the fields and sections of every ADR. */
export const ADR_TEMPLATE_FILE = "0000-template.md";

/** Directory of the playbooks, the step-by-step procedures, relative to the repository root. */
export const PLAYBOOK_DIRECTORY = "docs/dev/playbooks";

/** Directory of the Claude Code skills, one folder per playbook, relative to the repository root. */
export const SKILL_DIRECTORY = ".claude/skills";

/** File name of a Claude Code skill inside its folder. */
export const SKILL_FILE = "SKILL.md";

/** Language of the fenced blocks of a documentation page that CI runs as commands. */
export const DOC_COMMANDS_LANGUAGE = "sh";

/** Other shell languages, refused in a page whose commands run: their blocks would silently not run. */
export const DOC_COMMANDS_REFUSED_LANGUAGES: readonly string[] = ["bash", "console", "shell", "shellscript", "zsh"];

/** Comment on the line before a block that tells a reader what to do but must not run, such as a clone. */
export const DOC_COMMANDS_SKIP_MARKER = "<!-- not-run-in-ci -->";

/** Include of a file under a name, which a page asks its readers to create: `<<< path{lang} [name]`. */
export const DOC_COMMANDS_FILE_PATTERN = /^<<< (\S+?)(?:\{[^}]*\})? \[([^\]]+)\]\s*$/gm;

/** Variables of an env file that a page asks its readers to fill with a secret of their own. */
export const DOC_COMMANDS_SECRET_VARIABLES: readonly string[] = ["POSTGRES_PASSWORD", "SECRET_KEY"];

/** Directory of the pages of the documentation site, one folder per language, relative to the repository root. */
export const SITE_DOCS_DIRECTORY = "packages/site/docs";

/** Languages in which every page of the site is written: the source language, then its translation. */
export const SITE_LANGUAGES = ["en", "fr"] as const;

/** Directory of the locale files of the server, which reads nothing but `{name}` placeholders. */
export const SERVER_LOCALE_DIRECTORY = "packages/server/src/locales";

/** Directories of the locale files that people translate, one JSON file per locale, relative to the repository root. */
export const LOCALE_DIRECTORIES: readonly string[] = ["packages/web/src/locales", SERVER_LOCALE_DIRECTORY];

/** Locale file written by hand, in each of {@link LOCALE_DIRECTORIES}; the others are translated from it. */
export const SOURCE_LOCALE_FILE = "en-US.json";

/** Root manifest whose `version` is the version of the server and of its image. */
export const ROOT_MANIFEST_FILE = "package.json";

/**
 * Files whose image tags and links to the repository must name the version of the root manifest.
 *
 * Glob patterns, relative to the repository root.
 */
export const IMAGE_VERSION_FILES: readonly string[] = ["README.md", "docker/*.yaml", `${SITE_DOCS_DIRECTORY}/**/*.md`];

/** fvm configuration whose `flutter` field pins the Flutter SDK of the Dart packages. */
export const FVM_CONFIG_FILE = ".fvmrc";

/** Pubspec of the Dart workspace, whose `environment.flutter` tells Dependabot which Flutter SDK to resolve with. */
export const ROOT_PUBSPEC_FILE = "pubspec.yaml";

/** Class of the OpenAPI routers, which only `createRouter` may instantiate. */
export const ROUTER_CLASS_NAME = "OpenAPIHono";

/** Hosts whose server may receive the development accounts: this machine only, as `URL.hostname` writes them. */
export const DEV_ACCOUNTS_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "[::1]"];

/** The same hosts as `NO_PROXY` lists them, so that a request to this machine never goes through a proxy. */
export const DEV_ACCOUNTS_NO_PROXY = "localhost,127.0.0.1,::1";

/** Number of development accounts created when the command does not give one. */
export const DEV_ACCOUNTS_DEFAULT_COUNT = 3;

/** Path of the route of the server that creates an account. */
export const SIGN_UP_ROUTE = "/auth/sign-up/email";

/** Error code of a sign-up whose address already has an account. */
export const ACCOUNT_EXISTS_CODE = "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL";

/** Maximum time, in milliseconds, to wait for the answer to a sign-up before giving up. */
export const SIGN_UP_TIMEOUT_MS = 30_000;
