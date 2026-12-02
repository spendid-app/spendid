import { describe, expect, test } from "bun:test";
import { findNulCharacter, holdsNulCharacter } from "../src/utils/nul-characters";

const NUL = "\u0000";

describe("holdsNulCharacter", () => {
  test.each([
    ["", false],
    ["Trip to Lisbon", false],
    [`Trip${NUL}`, true],
    [NUL, true],
  ])("tells whether %p holds one: %p", (text, expected) => {
    expect(holdsNulCharacter(text)).toBe(expected);
  });
});

describe("findNulCharacter", () => {
  test("finds nothing in an input without one, whatever its shape", () => {
    expect(
      findNulCharacter({
        title: "Trip",
        count: 3,
        archived: false,
        icon: null,
        shares: [{ participantId: "p1" }],
      }),
    ).toBeUndefined();
  });

  test("answers an empty path for a text root", () => {
    expect(findNulCharacter(`a${NUL}`)).toEqual([]);
  });

  test("answers the keys down to a nested text, with the index of an array item", () => {
    expect(findNulCharacter({ payers: [{ name: "Ann" }, { name: `B${NUL}b` }] })).toEqual(["payers", "1", "name"]);
  });

  test("answers the path of a key that holds one", () => {
    expect(findNulCharacter({ tags: { [`a${NUL}`]: "x" } })).toEqual(["tags", `a${NUL}`]);
  });

  test("leaves out an object that is not plain, such as an uploaded file", () => {
    expect(findNulCharacter({ file: new File([`a${NUL}b`], `photo${NUL}.png`) })).toBeUndefined();
  });

  test("walks an object without a prototype", () => {
    const value: Record<string, unknown> = Object.create(null);

    value["title"] = NUL;

    expect(findNulCharacter(value)).toEqual(["title"]);
  });
});
