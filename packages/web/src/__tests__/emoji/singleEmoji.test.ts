import { afterEach, describe, expect, test, vi } from "vitest";

/** A `RegExp` as a browser without the `v` flag has it. */
class RegExpWithoutUnicodeSets extends RegExp {
  constructor(pattern: string | RegExp, flags?: string) {
    if (flags?.includes("v") === true) {
      throw new SyntaxError("Invalid flags supplied to RegExp constructor.");
    }

    super(pattern, flags);
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe.each(["with", "without"])("isSingleEmoji, %s the v flag", (support) => {
  async function load(): Promise<(text: string) => boolean> {
    vi.resetModules();

    if (support === "without") {
      vi.stubGlobal("RegExp", RegExpWithoutUnicodeSets);
    }

    const { isSingleEmoji } = await import("../../components/emoji/singleEmoji");

    return isSingleEmoji;
  }

  test.each(["😀", "❤️", "🇫🇷", "1️⃣", "👍🏽", "☝🏽", "👩‍👩‍👧", "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "🏳️‍🌈"])("accepts %s", async (text) => {
    expect((await load())(text)).toBe(true);
  });

  test.each(["", "a", "1", "ab", "😀😀", "🇫🇷🇩🇪", "😀a", "©"])("refuses '%s'", async (text) => {
    expect((await load())(text)).toBe(false);
  });
});

test("loads in a browser that refuses the v flag", async () => {
  vi.resetModules();
  const flags: (string | undefined)[] = [];
  vi.stubGlobal(
    "RegExp",
    class extends RegExpWithoutUnicodeSets {
      constructor(pattern: string | RegExp, given?: string) {
        flags.push(given);
        super(pattern, given);
      }
    },
  );

  const { isSingleEmoji } = await import("../../components/emoji/singleEmoji");

  expect(isSingleEmoji("😀")).toBe(true);
  expect(flags).toContain("v");
});
