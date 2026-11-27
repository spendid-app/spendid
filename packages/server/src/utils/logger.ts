import { LogTapeTransport } from "@loglayer/transport-logtape";
import { configureSync, getAnsiColorFormatter, getJsonLinesFormatter, getLogger } from "@logtape/logtape";
import type { LogLevel, LogRecord, Sink } from "@logtape/logtape";
import { redactByField } from "@logtape/redaction";
import { LogLayer } from "loglayer";

/**
 * Names of the fields whose value never reaches a log line, at any depth of a logged object or error.
 *
 * Payment method values, passwords, tokens, cookies and secrets, and the URLs that carry a password.
 */
const MASKED_FIELDS: readonly RegExp[] = [
  /pass(word|phrase)/i,
  /secret/i,
  /token/i,
  /cookie/i,
  /authorization/i,
  /private_?key/i,
  /(database|smtp)_?url/i,
  /payment_?methods?/i,
  /iban/i,
  /email/i,
  /phone/i,
];

/** Value written in place of a masked field. */
export const MASKED_VALUE = "[masked]";

const LOG_CATEGORY = "spendid";

/** Category under which LogTape reports its own problems. */
const LOGTAPE_META_CATEGORY = ["logtape", "meta"];

/** Writes one formatted log line. */
export type LineWriter = (line: string) => void;

/** Layout of the log lines: one JSON object per line for machines, or colored text for a person reading a terminal. */
export type LogFormat = "json" | "pretty";

type LineFormatter = (record: LogRecord) => string;

const PRETTY_HEAD_FORMATTER = getAnsiColorFormatter({
  timestamp: "time",
  level: "ABBR",
});

type SerializedError = Record<string, unknown>;

function writeToStdout(line: string): void {
  process.stdout.write(line);
}

function maskValue(): string {
  return MASKED_VALUE;
}

function serializeField(value: unknown): unknown {
  return value instanceof Error ? serializeError(value) : value;
}

/** Turns an error into a plain object, which the masking walks through, unlike an `Error`. */
function serializeError(error: Error): SerializedError {
  const fields: SerializedError = {};

  for (const [field, value] of Object.entries(error)) {
    fields[field] = serializeField(value);
  }

  return {
    ...fields,
    name: error.name,
    message: error.message,
    stack: error.stack,
    cause: serializeField(error.cause),
  };
}

/** A thrown value that is not an `Error` is logged under `thrown`, so that its masked fields are replaced too. */
function serializeThrown(thrown: unknown): SerializedError {
  return thrown instanceof Error ? serializeError(thrown) : { thrown };
}

/** Colored line of the head formatter, followed by the fields of the record as `name=value` pairs. */
function formatPretty(record: LogRecord): string {
  const head = PRETTY_HEAD_FORMATTER(record).trimEnd();
  const fields = Object.entries(record.properties).map(([name, value]) => `${name}=${JSON.stringify(value)}`);

  return fields.length === 0
    ? `${head}
`
    : `${head} ${fields.join(" ")}
`;
}

const LINE_FORMATTERS: Readonly<Record<LogFormat, () => LineFormatter>> = {
  json: getJsonLinesFormatter,
  pretty: () => formatPretty,
};

const logger = new LogLayer({
  transport: new LogTapeTransport({ logger: getLogger(LOG_CATEGORY) }),
  errorSerializer: serializeThrown,
});

/**
 * Sends the logs to a writer, from a level up, with the fields of {@link MASKED_FIELDS} masked before any formatting.
 *
 * Until it is called, logs are dropped. A new call replaces the previous configuration.
 *
 * @param level - Lowest level written.
 * @param write - Receives each line, ending with a line break; standard output by default.
 * @param format - Layout of the lines: JSON lines by default.
 */
export function configureLogging(level: LogLevel, write: LineWriter = writeToStdout, format: LogFormat = "json"): void {
  const formatRecord = LINE_FORMATTERS[format]();

  function writeRecord(record: LogRecord): void {
    write(formatRecord(record));
  }

  const sink: Sink = redactByField(writeRecord, {
    fieldPatterns: [...MASKED_FIELDS],
    action: maskValue,
  });

  configureSync({
    reset: true,
    sinks: { stdout: sink },
    loggers: [
      {
        category: LOG_CATEGORY,
        lowestLevel: level,
        sinks: ["stdout"],
      },
      {
        category: LOGTAPE_META_CATEGORY,
        lowestLevel: "warning",
        sinks: ["stdout"],
      },
    ],
  });
}

/** Fields logged with a message; the masked ones are replaced at any depth. */
export type LogData = Readonly<Record<string, unknown>>;

/**
 * Logs a detail of what the server is doing, for a person following it step by step.
 *
 * Fields never carry a request body, a credential or a URL with one; masking only covers the names of {@link MASKED_FIELDS}.
 *
 * @param message - Full sentence describing the step.
 * @param data - Fields that give its details.
 */
export function logDebug(message: string, data?: LogData): void {
  if (data === undefined) {
    logger.debug(message);

    return;
  }

  logger.withMetadata(data).debug(message);
}

/**
 * Logs an event of the normal operation of the server.
 *
 * @param message - Full sentence describing the event.
 * @param data - Fields that give its details.
 */
export function logInfo(message: string, data?: LogData): void {
  if (data === undefined) {
    logger.info(message);

    return;
  }

  logger.withMetadata(data).info(message);
}

/**
 * Logs an unexpected situation that the server goes on from.
 *
 * @param message - Full sentence describing the situation.
 */
export function logWarning(message: string): void {
  logger.warn(message);
}

/**
 * Logs an unexpected error with its message, its stack, its cause and its own fields, the masked ones replaced.
 *
 * @param message - Full sentence describing where the error happened.
 * @param error - The error that was caught.
 */
export function logError(message: string, error: unknown): void {
  logger.withError(error).error(message);
}
