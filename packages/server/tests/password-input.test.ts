import { describe, expect, test } from "bun:test";
import { PassThrough, Readable } from "node:stream";
import { PasswordInputError, readNewPassword, typeKeys } from "../src/utils/password-input";
import { rejectionOf } from "./rejection";

const PASSWORD = "correct horse";

/** Terminal in raw mode that receives the given chunks of keys, one after the other. */
type FakeTerminal = {
  readonly stream: NodeJS.ReadStream;
  /** Raw mode set by each call of `setRawMode`, in order. */
  readonly rawModes: boolean[];
};

function fakeTerminal(chunks: readonly string[]): FakeTerminal {
  const rawModes: boolean[] = [];
  const terminal = Object.assign(new PassThrough(), {
    isTTY: true,
    setRawMode(mode: boolean): PassThrough {
      rawModes.push(mode);

      return terminal;
    },
  });

  for (const chunk of chunks) {
    terminal.write(chunk);
  }

  return {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a stream with the members of a terminal it uses
    stream: terminal as unknown as NodeJS.ReadStream,
    rawModes,
  };
}

/** Output that keeps what is written to it. */
function recordingOutput(): { readonly stream: PassThrough; readonly text: () => string } {
  const stream = new PassThrough();
  const chunks: string[] = [];

  stream.on("data", (chunk: Buffer) => {
    chunks.push(chunk.toString("utf8"));
  });

  return {
    stream,
    text: (): string => chunks.join(""),
  };
}

function pipeOf(text: string): NodeJS.ReadStream {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a pipe, which is not a terminal
  return Readable.from([Buffer.from(text)]) as unknown as NodeJS.ReadStream;
}

describe("keys typed in a terminal", () => {
  test("add printable characters and end at Enter, keeping what follows for the next line", () => {
    expect(typeKeys("", "abc")).toEqual({
      text: "abc",
      done: false,
      rest: "",
    });
    expect(typeKeys("abc", "dé\rnext line")).toEqual({
      text: "abcdé",
      done: true,
      rest: "next line",
    });
  });

  test("erase the last character, and ignore escape sequences and control characters", () => {
    expect(typeKeys("abc", "\u007f")).toEqual({
      text: "ab",
      done: false,
      rest: "",
    });
    expect(typeKeys("abc", "\b\tx")).toEqual({
      text: "abx",
      done: false,
      rest: "",
    });
    expect(typeKeys("abc", "\u001b[D")).toEqual({
      text: "abc",
      done: false,
      rest: "",
    });
  });

  test("cancel at Ctrl+C or Ctrl+D", () => {
    expect(() => typeKeys("abc", "\u0003")).toThrow(PasswordInputError);
    expect(() => typeKeys("", "\u0004")).toThrow("The input of the password was cancelled.");
  });
});

describe("new password", () => {
  test("is the first line of standard input when it is not a terminal", async () => {
    expect(await readNewPassword(pipeOf(`${PASSWORD}\r\nsecond line\n`))).toBe(PASSWORD);
    expect(await readNewPassword(pipeOf(PASSWORD))).toBe(PASSWORD);
  });

  test("is typed twice in a terminal, in raw mode, and never echoed", async () => {
    const terminal = fakeTerminal([`${PASSWORD}\r`, `${PASSWORD}\r`]);
    const output = recordingOutput();

    expect(await readNewPassword(terminal.stream, output.stream)).toBe(PASSWORD);
    expect(terminal.rawModes).toEqual([true, false]);
    expect(output.text()).toBe("New password: \nNew password again: \n");
  });

  test("reads both lines of a paste", async () => {
    const terminal = fakeTerminal([`${PASSWORD}\r${PASSWORD}\r`]);

    expect(await readNewPassword(terminal.stream, recordingOutput().stream)).toBe(PASSWORD);
  });

  test("is refused when the two passwords typed differ", async () => {
    const terminal = fakeTerminal([`${PASSWORD}\r`, "another one\r"]);
    const output = recordingOutput();
    const error = await rejectionOf(readNewPassword(terminal.stream, output.stream));

    expect(error).toBeInstanceOf(PasswordInputError);
    expect(error).toHaveProperty("message", "The two passwords typed differ.");
    expect(terminal.rawModes.at(-1)).toBe(false);
  });
});
