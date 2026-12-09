import { describe, expect, test } from "bun:test";

import { SPLIT_ERROR_CODES } from "../../src/index";
import { compareParticipantIds, readParticipantId } from "../../src/splits/participants";
import { splitErrorCodeOf } from "./error-code";

const A = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a01";
const B = "0193a8c2-5e10-7cc1-9a3e-4f2b8d6e1a02";

describe("readParticipantId", () => {
  test("returns a lowercase canonical UUID unchanged", () => {
    expect(readParticipantId(A)).toBe(A);
  });

  test.each([
    ["a trailing character", `${A}0`],
    ["a trailing line break", `${A}\n`],
    ["a leading character", `0${A}`],
    ["a leading space", ` ${A}`],
    ["an uppercase digit", A.toUpperCase()],
    ["a missing hyphen", A.replace("-", "")],
    ["an empty string", ""],
  ])("rejects an identifier with %s", (_description, participantId) => {
    expect(splitErrorCodeOf(() => readParticipantId(participantId))).toBe(SPLIT_ERROR_CODES.invalidParticipantId);
  });
});

describe("compareParticipantIds", () => {
  test("orders identifiers by their bytes", () => {
    expect(compareParticipantIds(A, B)).toBe(-1);
    expect(compareParticipantIds(B, A)).toBe(1);
    expect(compareParticipantIds(A, A)).toBe(0);
  });
});
