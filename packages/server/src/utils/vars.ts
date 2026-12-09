import { readFileSync } from "node:fs";
import { z } from "@hono/zod-openapi";
import type { LogLevel } from "@logtape/logtape";
import { BYTES_PER_MIB, DEFAULT_SERVER_LIMITS, SERVER_LIMIT_MAXIMUMS } from "@spendid/shared";
import type { ServerLimits } from "@spendid/shared";
import { DEFAULT_IMAGE_ENCODES } from "../images/image-encodes";
import type { LogFormat } from "./logger";
import { INITIAL_KEY_VERSION, createPaymentMethodKeyRing } from "./payment-method-cipher";
import type { PaymentMethodKeyRing } from "./payment-method-cipher";
import { VERSION_PATTERN } from "./server-version";
import { SQLITE_SCHEME, sqliteFilePath } from "./sqlite-url";
import { DEFAULT_EVENT_STREAMS_PER_ACCOUNT } from "./user-streams";

/** Port the server listens on when `PORT` is not set. */
export const DEFAULT_PORT = 3000;

/** Connections of the PostgreSQL pool when `POSTGRES_POOL_SIZE` is not set. */
export const DEFAULT_POSTGRES_POOL_SIZE = 10;

const DEFAULT_STORAGE_DIR = "/data/media";

/** Smallest length of `SECRET_KEY` and `SECRET_KEY_PREVIOUS`, in bytes of their UTF-8 encoding. */
export const SECRET_KEY_MIN_BYTES = 32;

/** Largest `SECRET_KEY_VERSION`: the largest `payment_methods.key_version`, a `smallint`. */
export const SECRET_KEY_VERSION_MAX = 32_767;

/** Highest value of `EVENT_STREAMS_PER_ACCOUNT`. */
export const EVENT_STREAMS_PER_ACCOUNT_MAX = 100;

/** Highest value of `IMAGE_ENCODES`. */
export const IMAGE_ENCODES_MAX = 16;

const LOG_LEVELS = ["trace", "debug", "info", "warning", "error", "fatal"] as const satisfies readonly LogLevel[];

/** Log level when `LOG_LEVEL` is not set, also used to report invalid variables. */
export const DEFAULT_LOG_LEVEL = "info" satisfies LogLevel;

/** Variables that can also be given as the path of a file holding the value, in `<name>_FILE`, for Docker secrets. */
export const FILE_VARIABLES = ["SECRET_KEY", "SECRET_KEY_PREVIOUS", "DATABASE_URL", "SMTP_URL"] as const;

const FILE_SUFFIX = "_FILE";

/** Final line break that editors and `echo` add to a secret file, and that is not part of the value. */
const FINAL_LINE_BREAK = /\r?\n$/;

/** Who may sign up: anyone, with a code or an invitation link, or nobody. */
export const REGISTRATION_MODES = ["open", "invite", "closed"] as const;

const encoder = new TextEncoder();

/** Raised when an environment variable is missing or invalid; its message names every faulty variable. */
export class InvalidVarsError extends Error {
  /** @param problems - One full sentence per faulty variable. */
  constructor(problems: readonly string[]) {
    super(`The environment variables are invalid: ${problems.join(" ")}`);
    this.name = "InvalidVarsError";
  }
}

function limitSchema(name: string, defaultValue: number, maximum: number): z.ZodDefault<z.ZodCoercedNumber> {
  return z.coerce
    .number()
    .int(`${name} must be an integer.`)
    .min(1, `${name} must be at least 1.`)
    .max(maximum, `${name} must be at most ${maximum}.`)
    .default(defaultValue);
}

function secretKeySchema(name: string): z.ZodString {
  return z
    .string({ error: `${name} is required.` })
    .refine(
      (key) => encoder.encode(key).length >= SECRET_KEY_MIN_BYTES,
      `${name} must be at least ${SECRET_KEY_MIN_BYTES} bytes long.`,
    );
}

/** A URL of another scheme passes: it is no SQLite URL to check. */
function namesItsSqliteFile(url: string): boolean {
  return !SQLITE_SCHEME.test(url) || sqliteFilePath(url) !== undefined;
}

function splitUrlList(urls: string): string[] {
  return urls
    .split(",")
    .map((url) => url.trim())
    .filter((url) => url !== "");
}

const databaseUrlSchema = z
  .url({
    protocol: /^(postgres(ql)?|sqlite)$/,
    error: "DATABASE_URL must be a postgres://, postgresql:// or sqlite:// URL.",
  })
  .refine(
    namesItsSqliteFile,
    "DATABASE_URL must name a SQLite file by an absolute path, such as sqlite:///data/spendid.db.",
  );

const databaseVarsSchema = z.object({ DATABASE_URL: databaseUrlSchema });

const varsSchema = z
  .object({
    DATABASE_URL: databaseUrlSchema,
    BASE_URL: z.url({
      protocol: /^https?$/,
      error: "BASE_URL must be an http:// or https:// URL.",
    }),
    SECRET_KEY: secretKeySchema("SECRET_KEY"),
    SECRET_KEY_VERSION: z.coerce
      .number()
      .int("SECRET_KEY_VERSION must be an integer.")
      .min(INITIAL_KEY_VERSION, `SECRET_KEY_VERSION must be at least ${INITIAL_KEY_VERSION}.`)
      .max(SECRET_KEY_VERSION_MAX, `SECRET_KEY_VERSION must be at most ${SECRET_KEY_VERSION_MAX}.`)
      .default(INITIAL_KEY_VERSION),
    SECRET_KEY_PREVIOUS: secretKeySchema("SECRET_KEY_PREVIOUS").optional(),
    WEB_URLS: z
      .string()
      .transform(splitUrlList)
      .pipe(
        z.array(
          z.url({
            protocol: /^https?$/,
            error: "WEB_URLS must list http:// or https:// URLs.",
          }),
        ),
      )
      .default([]),
    REGISTRATION: z.enum(REGISTRATION_MODES, { error: "REGISTRATION must be open, invite or closed." }).default("open"),
    INVITE_CODE: z.string().optional(),
    SMTP_URL: z
      .url({
        protocol: /^smtps?$/,
        error: "SMTP_URL must be an smtp:// or smtps:// URL.",
      })
      .optional(),
    SMTP_FROM: z.string().optional(),
    STORAGE_DIR: z.string().default(DEFAULT_STORAGE_DIR),
    LIMIT_PARTICIPANTS: limitSchema(
      "LIMIT_PARTICIPANTS",
      DEFAULT_SERVER_LIMITS.participantsPerGroup,
      SERVER_LIMIT_MAXIMUMS.participantsPerGroup,
    ),
    LIMIT_EXPENSES: limitSchema(
      "LIMIT_EXPENSES",
      DEFAULT_SERVER_LIMITS.expensesPerGroup,
      SERVER_LIMIT_MAXIMUMS.expensesPerGroup,
    ),
    LIMIT_PHOTOS_PER_EXPENSE: limitSchema(
      "LIMIT_PHOTOS_PER_EXPENSE",
      DEFAULT_SERVER_LIMITS.photosPerExpense,
      SERVER_LIMIT_MAXIMUMS.photosPerExpense,
    ),
    LIMIT_PHOTO_MB: limitSchema(
      "LIMIT_PHOTO_MB",
      DEFAULT_SERVER_LIMITS.photoBytes / BYTES_PER_MIB,
      SERVER_LIMIT_MAXIMUMS.photoBytes / BYTES_PER_MIB,
    ),
    EVENT_STREAMS_PER_ACCOUNT: limitSchema(
      "EVENT_STREAMS_PER_ACCOUNT",
      DEFAULT_EVENT_STREAMS_PER_ACCOUNT,
      EVENT_STREAMS_PER_ACCOUNT_MAX,
    ),
    IMAGE_ENCODES: limitSchema("IMAGE_ENCODES", DEFAULT_IMAGE_ENCODES, IMAGE_ENCODES_MAX),
    PUSH_WEBPUSH: z.stringbool({ error: "PUSH_WEBPUSH must be true or false." }).default(false),
    PUSH_UNIFIEDPUSH: z.stringbool({ error: "PUSH_UNIFIEDPUSH must be true or false." }).default(false),
    PUSH_FCM_RELAY_URL: z
      .url({
        protocol: /^https$/,
        error: "PUSH_FCM_RELAY_URL must be an https:// URL.",
      })
      .optional(),
    PUSH_FCM_RELAY_TOKEN: z.string().optional(),
    MIN_CLIENT_VERSION: z
      .string()
      .regex(VERSION_PATTERN, "MIN_CLIENT_VERSION must be a version such as 1.4.0.")
      .optional(),
    LOG_LEVEL: z
      .enum(LOG_LEVELS, { error: `LOG_LEVEL must be one of ${LOG_LEVELS.join(", ")}.` })
      .default(DEFAULT_LOG_LEVEL),
    TRUST_PROXY: z.stringbool({ error: "TRUST_PROXY must be true or false." }).default(false),
    PORT: z.coerce.number().int().min(1).max(65_535).default(DEFAULT_PORT),
    BETTER_AUTH_TELEMETRY: z
      .stringbool({ error: "BETTER_AUTH_TELEMETRY must be true or false." })
      .optional()
      .refine(
        (enabled) => enabled !== true,
        "BETTER_AUTH_TELEMETRY must stay unset or false: spendid sends no telemetry.",
      ),
    POSTGRES_POOL_SIZE: z.coerce
      .number()
      .int("POSTGRES_POOL_SIZE must be an integer.")
      .min(1, "POSTGRES_POOL_SIZE must be at least 1.")
      .default(DEFAULT_POSTGRES_POOL_SIZE),
  })
  .refine((vars) => vars.REGISTRATION !== "invite" || vars.INVITE_CODE !== undefined, {
    path: ["INVITE_CODE"],
    error: "INVITE_CODE is required when REGISTRATION is invite.",
  })
  .refine((vars) => vars.SECRET_KEY_PREVIOUS === undefined || vars.SECRET_KEY_VERSION > INITIAL_KEY_VERSION, {
    path: ["SECRET_KEY_VERSION"],
    error: `SECRET_KEY_PREVIOUS needs a SECRET_KEY_VERSION of at least ${INITIAL_KEY_VERSION + 1}: it is the secret of the version before.`,
  })
  .refine((vars) => vars.SECRET_KEY_PREVIOUS !== vars.SECRET_KEY, {
    path: ["SECRET_KEY_PREVIOUS"],
    error: "SECRET_KEY_PREVIOUS must differ from SECRET_KEY.",
  })
  .refine((vars) => (vars.SMTP_URL === undefined) === (vars.SMTP_FROM === undefined), {
    path: ["SMTP_FROM"],
    error: "SMTP_URL and SMTP_FROM must be set together.",
  })
  .refine((vars) => (vars.PUSH_FCM_RELAY_URL === undefined) === (vars.PUSH_FCM_RELAY_TOKEN === undefined), {
    path: ["PUSH_FCM_RELAY_TOKEN"],
    error: "PUSH_FCM_RELAY_URL and PUSH_FCM_RELAY_TOKEN must be set together.",
  });

/** Validated environment variables of the server. */
export type Vars = z.infer<typeof varsSchema>;

/** An empty variable, as `NAME=` in an env file, counts as unset, so that its default applies. */
function withoutEmptyValues(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined && value !== ""));
}

function readSecretFile(name: string, path: string): string {
  try {
    return readFileSync(path, "utf8").replace(FINAL_LINE_BREAK, "");
  } catch {
    throw new InvalidVarsError([`${name}${FILE_SUFFIX} names a file that cannot be read.`]);
  }
}

function withFileValues(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const resolved = { ...env };

  for (const name of FILE_VARIABLES) {
    const path = env[`${name}${FILE_SUFFIX}`];

    if (path === undefined) {
      continue;
    }

    if (env[name] !== undefined) {
      throw new InvalidVarsError([`Set ${name} or ${name}${FILE_SUFFIX}, not both.`]);
    }

    resolved[name] = readSecretFile(name, path);
  }

  return resolved;
}

function describeIssue(issue: z.core.$ZodIssue): string {
  const message = issue.message.endsWith(".") ? issue.message : `${issue.message}.`;

  return `${issue.path.join(".")}: ${message}`;
}

/**
 * Reads and validates the environment variables of the server.
 *
 * An empty variable counts as unset. A variable of {@link FILE_VARIABLES} can instead be given as `<name>_FILE`, the
 * path of a file whose content, without its final line break, is the value.
 *
 * @param env - Environment to read, `process.env` by default.
 * @returns The validated variables, with their defaults applied.
 * @throws {InvalidVarsError} A variable is missing or invalid, both a variable and its `_FILE` are set, or a `_FILE`
 * cannot be read.
 */
export function readVars(env: NodeJS.ProcessEnv = process.env): Vars {
  return parseVars(varsSchema, env);
}

/**
 * Reads and validates `DATABASE_URL` alone, for a command that needs no other variable of the server.
 *
 * It reads `DATABASE_URL_FILE` as {@link readVars} does, and ignores every other variable.
 *
 * @param env - Environment to read, `process.env` by default.
 * @returns The database URL.
 * @throws {InvalidVarsError} `DATABASE_URL` is missing or invalid, or its `_FILE` cannot be read.
 */
export function readDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return parseVars(databaseVarsSchema, env).DATABASE_URL;
}

function parseVars<Schema extends z.ZodType>(schema: Schema, env: NodeJS.ProcessEnv): z.infer<Schema> {
  const result = schema.safeParse(withFileValues(withoutEmptyValues(env)));

  if (!result.success) {
    throw new InvalidVarsError(result.error.issues.map(describeIssue));
  }

  return result.data;
}

/**
 * Gathers the per-instance limits of the variables, in the shape served to clients.
 *
 * @param vars - Validated variables.
 * @returns The limits, the size of a photo in bytes.
 */
export function serverLimits(vars: Vars): ServerLimits {
  return {
    participantsPerGroup: vars.LIMIT_PARTICIPANTS,
    expensesPerGroup: vars.LIMIT_EXPENSES,
    photosPerExpense: vars.LIMIT_PHOTOS_PER_EXPENSE,
    photoBytes: vars.LIMIT_PHOTO_MB * BYTES_PER_MIB,
  };
}

/**
 * Gathers the keys of the payment methods from the secrets of the variables.
 *
 * `SECRET_KEY` encrypts with the version `SECRET_KEY_VERSION`; `SECRET_KEY_PREVIOUS`, during a rotation, still reads the
 * values of the version before until the re-encryption command moves them to the current one.
 *
 * @param vars - Validated variables.
 * @returns The key ring of the payment methods.
 */
export function paymentMethodKeyRing(vars: Vars): PaymentMethodKeyRing {
  const previous =
    vars.SECRET_KEY_PREVIOUS === undefined
      ? []
      : [
          {
            version: vars.SECRET_KEY_VERSION - 1,
            secret: vars.SECRET_KEY_PREVIOUS,
          },
        ];

  return createPaymentMethodKeyRing(
    {
      version: vars.SECRET_KEY_VERSION,
      secret: vars.SECRET_KEY,
    },
    previous,
  );
}

/** PostgreSQL test database used when `TEST_DATABASE_URL` is not set. */
export const DEFAULT_TEST_DATABASE_URL = "postgres://spendid:spendid@localhost:5433/spendid_test";

const testVarsSchema = z.object({
  TEST_DATABASE_URL: z
    .url({ protocol: /^postgres(ql)?$/ })
    .refine((url) => new URL(url).pathname.endsWith("_test"), "The test database name must end with _test.")
    .default(DEFAULT_TEST_DATABASE_URL),
  PUSH_BROWSER_TEST: z.stringbool().default(false),
});

/** Validated environment variables of the server tests. */
export type TestVars = z.infer<typeof testVarsSchema>;

/**
 * Reads and validates the environment variables of the server tests.
 *
 * @param env - Environment to read, `process.env` by default.
 * @returns The validated variables, with their defaults applied.
 */
export function readTestVars(env: NodeJS.ProcessEnv = process.env): TestVars {
  return testVarsSchema.parse(env);
}

/**
 * Picks the layout of the logs from the environment.
 *
 * It is JSON lines when `NODE_ENV` is `production`, as in the Docker image, and readable text otherwise, as in
 * `bun run dev`.
 *
 * @param env - Environment to read, `process.env` by default.
 * @returns The format to give to `configureLogging`.
 */
export function readLogFormat(env: NodeJS.ProcessEnv = process.env): LogFormat {
  return env["NODE_ENV"] === "production" ? "json" : "pretty";
}
