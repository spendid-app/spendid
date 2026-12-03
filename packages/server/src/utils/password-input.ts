import type { Writable } from "node:stream";

/** Keys that end the line in a terminal in raw mode. */
const ENTER_KEYS: ReadonlySet<string> = new Set(["\r", "\n"]);

/** Keys that remove the last character: DEL, which most terminals send, and backspace. */
const ERASE_KEYS: ReadonlySet<string> = new Set(["\u007f", "\b"]);

/** Ctrl+C and Ctrl+D, which cancel the input. */
const CANCEL_KEYS: ReadonlySet<string> = new Set(["\u0003", "\u0004"]);

/** First character of an escape sequence, sent by the arrow and function keys. */
const ESCAPE = "\u001b";

/** First character that is not a control character. */
const FIRST_PRINTABLE = " ";

const PROMPT = "New password: ";

const CONFIRMATION_PROMPT = "New password again: ";

/** Line break that ends what a script writes on standard input. */
const LINE_BREAK = /\r?\n/;

/** Raised when the password cannot be read: the input was cancelled, or the two passwords typed differ. */
export class PasswordInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PasswordInputError";
  }
}

/** Line typed so far in a terminal, whether Enter ended it, and the keys that came after Enter. */
export type TypedLine = {
  readonly text: string;
  readonly done: boolean;
  /** Keys of the same chunk after Enter, for the next line; empty while the line is not done. */
  readonly rest: string;
};

/** Standard input of the process: a terminal, or a pipe or a file. */
type PasswordSource = NodeJS.ReadStream;

/**
 * Applies keys read from a terminal in raw mode to the line typed so far.
 *
 * Printable characters are added and erase keys remove the last one; an escape sequence (arrow keys) and the other
 * control characters are ignored. Keys after Enter, from a paste of several lines, are kept for the next line.
 *
 * @param text - Line typed before these keys.
 * @param keys - One chunk read from the terminal: one key, or several when text is pasted.
 * @returns The line after these keys.
 * @throws {PasswordInputError} Ctrl+C or Ctrl+D was pressed.
 */
export function typeKeys(text: string, keys: string): TypedLine {
  if (keys.startsWith(ESCAPE)) {
    return {
      text,
      done: false,
      rest: "",
    };
  }

  let typed = text;
  let consumed = 0;

  for (const key of keys) {
    consumed += key.length;

    if (CANCEL_KEYS.has(key)) {
      throw new PasswordInputError("The input of the password was cancelled.");
    }

    if (ENTER_KEYS.has(key)) {
      return {
        text: typed,
        done: true,
        rest: keys.slice(consumed),
      };
    }

    if (ERASE_KEYS.has(key)) {
      typed = typed.slice(0, -1);
    } else if (key >= FIRST_PRINTABLE) {
      typed += key;
    }
  }

  return {
    text: typed,
    done: false,
    rest: "",
  };
}

/**
 * Reads lines from a terminal without echoing them: raw mode keeps the terminal from showing the keys.
 *
 * @param terminal - Standard input, a terminal.
 * @param output - Where the prompts are written, never standard output, which carries the logs.
 * @param prompts - Text written before each line, one line per prompt.
 * @returns The lines, without their line breaks.
 * @throws {PasswordInputError} The input was cancelled.
 */
async function readHiddenLines(
  terminal: PasswordSource,
  output: Writable,
  prompts: readonly string[],
): Promise<string[]> {
  const lines: string[] = [];
  let text = "";

  output.write(prompts[0] ?? "");
  terminal.setRawMode(true);
  terminal.setEncoding("utf8");

  /** Applies a chunk of keys, and tells whether every line is read. */
  function applyKeys(keys: string): boolean {
    let pending = keys;

    while (pending !== "") {
      const line = typeKeys(text, pending);

      text = line.done ? "" : line.text;
      pending = line.rest;

      if (line.done) {
        lines.push(line.text);
        output.write("\n");

        if (lines.length === prompts.length) {
          return true;
        }

        output.write(prompts[lines.length] ?? "");
      }
    }

    return false;
  }

  return await new Promise<string[]>((resolve, reject) => {
    function stopReading(): void {
      terminal.off("data", onKeys);
      terminal.setRawMode(false);
      terminal.pause();
    }

    function onKeys(keys: string): void {
      try {
        if (applyKeys(keys)) {
          stopReading();
          resolve(lines);
        }
      } catch (error) {
        stopReading();
        output.write("\n");
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    }

    terminal.on("data", onKeys);
    terminal.resume();
  });
}

/** Reads the first line of a pipe or a file, up to its end. */
async function readFirstLine(source: PasswordSource): Promise<string> {
  const chunks: Buffer[] = [];

  for await (const chunk of source) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }

  const [firstLine = ""] = Buffer.concat(chunks).toString("utf8").split(LINE_BREAK, 1);

  return firstLine;
}

/**
 * Reads a new password, never from the command line, where it would stay in the shell history.
 *
 * In a terminal, the password is typed twice without being shown, after a prompt written to `output`; otherwise it is
 * the first line of standard input, for a script.
 *
 * @param source - Standard input of the process.
 * @param output - Where the prompts are written; standard error by default, since standard output carries the logs.
 * @returns The password.
 * @throws {PasswordInputError} The input was cancelled, or the two passwords typed differ.
 */
export async function readNewPassword(
  source: PasswordSource = process.stdin,
  output: Writable = process.stderr,
): Promise<string> {
  if (!source.isTTY) {
    return await readFirstLine(source);
  }

  const [password = "", confirmation] = await readHiddenLines(source, output, [PROMPT, CONFIRMATION_PROMPT]);

  if (password !== confirmation) {
    throw new PasswordInputError("The two passwords typed differ.");
  }

  return password;
}
