import { DESCRIPTION_LENGTH, GROUP_TITLE_LENGTH, PARTICIPANT_NAME_LENGTH } from "@spendid/shared";
import { describe, expect, test } from "vitest";
import type { z } from "zod";
import type { Translate } from "../components/auth/schemas";
import {
  groupCreationSchema,
  participantNameKey,
  type GroupCreationForm,
  type ParticipantRules,
} from "../components/group/schemas";

/** A translator that writes the key and its parameters, so that a test reads which message a check chose. */
const keys: Translate = (key, named) => (named === undefined ? key : `${key} ${JSON.stringify(named)}`);

const RULES: ParticipantRules = { maxParticipants: 4 };

const GROUP_ID = "01900000-0000-7000-8000-000000000001";

function participant(index: number, name: string): GroupCreationForm["participants"][number] {
  return { id: `01900000-0000-7000-8000-00000000010${index}`, name };
}

function form(overrides: Partial<GroupCreationForm> = {}): GroupCreationForm {
  return {
    id: GROUP_ID,
    title: "Italy trip",
    icon: "",
    description: "",
    currencyCode: "EUR",
    meId: participant(1, "Ana").id,
    participants: [],
    ...overrides,
  };
}

/** The message of each failing field, by its path, as the form shows them. */
function errorsOf(schema: z.ZodType, values: unknown): Record<string, string> {
  const result = schema.safeParse(values);

  if (result.success) {
    return {};
  }

  return Object.fromEntries(result.error.issues.map((issue) => [issue.path.join("."), issue.message]));
}

function errors(values: GroupCreationForm, rules: ParticipantRules = RULES): Record<string, string> {
  return errorsOf(groupCreationSchema(keys, rules), values);
}

describe("groupCreationSchema", () => {
  test("trims the values, and turns an empty icon or description into none", () => {
    expect(
      groupCreationSchema(keys, RULES).parse(form({ title: " Italy trip ", participants: [participant(1, " Ben ")] })),
    ).toEqual({
      id: GROUP_ID,
      title: "Italy trip",
      icon: null,
      description: null,
      currencyCode: "EUR",
      meId: participant(1, "Ana").id,
      participants: [participant(1, "Ben")],
    });
  });

  test("asks for a title and the name of each participant", () => {
    expect(errors(form({ title: "  ", participants: [participant(1, " ")] }))).toEqual({
      title: "groupForm.errors.required",
      "participants.0.name": "groupForm.errors.required",
    });
  });

  test("keeps the title, the description and the names within the lengths of the server", () => {
    expect(
      errors(
        form({
          title: "t".repeat(GROUP_TITLE_LENGTH.max + 1),
          description: "d".repeat(DESCRIPTION_LENGTH.max + 1),
          participants: [participant(1, "n".repeat(PARTICIPANT_NAME_LENGTH.max + 1))],
        }),
      ),
    ).toEqual({
      title: `groupForm.errors.titleTooLong {"max":${GROUP_TITLE_LENGTH.max}}`,
      description: `groupForm.errors.descriptionTooLong {"max":${DESCRIPTION_LENGTH.max}}`,
      "participants.0.name": `groupForm.errors.nameTooLong {"max":${PARTICIPANT_NAME_LENGTH.max}}`,
    });
  });

  test.each(["🍕", "🇮🇹", "👩‍👩‍👧", "1️⃣"])("takes the emoji %s as an icon", (icon) => {
    expect(errors(form({ icon }))).toEqual({});
  });

  test.each(["IT", "🍕🍝", "a🍕"])("refuses the icon %s, which is not one emoji", (icon) => {
    expect(errors(form({ icon }))).toEqual({ icon: "groupForm.errors.notAnEmoji" });
  });

  test.each(["eur", "XYZ", ""])("refuses the currency %j", (currencyCode) => {
    expect(errors(form({ currencyCode }))).toEqual({ currencyCode: "groupForm.errors.currency" });
  });

  test("refuses a participant named as an earlier one, whatever the case or the form", () => {
    expect(
      errors(
        form({
          participants: [
            participant(1, "Ana"),
            participant(2, "ANA"),
            participant(3, "Chlo\u00e9"),
            participant(4, "chloe\u0301"),
          ],
        }),
      ),
    ).toEqual({
      "participants.1.name": 'groupForm.errors.nameTaken {"name":"ANA"}',
      "participants.3.name": 'groupForm.errors.nameTaken {"name":"chloe\u0301"}',
    });
  });

  test("counts every participant, the creator's included, in the limit of the instance", () => {
    const names = ["Ana", "Ben", "Chloe", "Dan", "Eve"];
    const rows = names.map((name, index) => participant(index + 1, name));

    expect(errors(form({ participants: rows.slice(0, 4) }))).toEqual({});
    expect(errors(form({ participants: rows }))).toEqual({
      participants: 'groupForm.errors.tooManyParticipants {"max":4}',
    });
  });
});

describe("participantNameKey", () => {
  test("gives the same key to names that differ by case, Unicode form or surrounding spaces", () => {
    expect(participantNameKey(" Chloé ")).toBe(participantNameKey("CHLOE\u0301"));
  });
});
