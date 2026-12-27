import { describe, expect, test } from "vitest";
import { createRowSlots } from "../../lib/rowSlots";

function isDinner(id: string): boolean {
  return id === "dinner";
}

describe("createRowSlots", () => {
  test("keeps the element of a row that stays", () => {
    const slotsOf = createRowSlots();
    const [first, second] = slotsOf([
      { id: "a", kind: "expense" },
      { id: "b", kind: "expense" },
    ]);

    expect(
      slotsOf([
        { id: "b", kind: "expense" },
        { id: "a", kind: "expense" },
      ]),
    ).toEqual([second, first]);
  });

  test("gives a row that comes the element of a row of the same kind that left", () => {
    const slotsOf = createRowSlots();
    const [, leaving] = slotsOf([
      { id: "a", kind: "expense" },
      { id: "b", kind: "expense" },
      { id: "monday", kind: "day" },
    ]);

    const [, , coming] = slotsOf([
      { id: "a", kind: "expense" },
      { id: "monday", kind: "day" },
      { id: "c", kind: "expense" },
    ]);

    expect(coming).toBe(leaving);
  });

  test("gives a new element when no row of the same kind left, and never one element to two rows", () => {
    const slotsOf = createRowSlots();
    slotsOf([{ id: "monday", kind: "day" }]);

    const slots = slotsOf([
      { id: "a", kind: "expense" },
      { id: "b", kind: "expense" },
    ]);

    expect(new Set(slots).size).toBe(2);
  });

  test("never hands on the element of a row that had the focus, which a dialog that closes may give the focus back to", () => {
    const slotsOf = createRowSlots();
    const [dinner] = slotsOf([{ id: "dinner", kind: "expense" }], isDinner);

    expect(slotsOf([{ id: "taxi", kind: "expense" }], isDinner)).not.toEqual([dinner]);
  });
});
