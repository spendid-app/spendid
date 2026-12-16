import { isCurrencyCode, isWithdrawnCurrencyCode } from "@spendid/core";
import { DESCRIPTION_LENGTH, GROUP_TITLE_LENGTH, ICON_MAX_LENGTH, PARTICIPANT_NAME_LENGTH } from "@spendid/shared";
import { z } from "zod";
import type { Translate } from "../auth/schemas";

/** Message keys of the errors that the group form shows before it sends anything. */
const ERROR_KEYS = {
  required: "groupForm.errors.required",
  titleTooLong: "groupForm.errors.titleTooLong",
  notAnEmoji: "groupForm.errors.notAnEmoji",
  descriptionTooLong: "groupForm.errors.descriptionTooLong",
  currency: "groupForm.errors.currency",
  nameTooLong: "groupForm.errors.nameTooLong",
  nameTaken: "groupForm.errors.nameTaken",
  tooManyParticipants: "groupForm.errors.tooManyParticipants",
} as const;

/** One emoji, as Unicode recommends it for interchange: a flag, a keycap or a sequence count as one. */
const SINGLE_EMOJI = /^\p{RGI_Emoji}$/v;

/** What the form compares its participants with. */
export interface ParticipantRules {
  /** Name of the participant of the creator, as the form shows it; unknown while the name of the account is read. */
  readonly creatorName: string | undefined;
  /** Most participants of a group on the instance, the creator included. */
  readonly maxParticipants: number;
}

/** A text trimmed and optional: empty, it is `null`. */
type OptionalText = z.ZodPipe<z.ZodString, z.ZodTransform<string | null, string>>;

const PARTICIPANT_ROW = z.object({ id: z.uuid(), name: z.string() });

type ParticipantRowSchema = z.ZodObject<{ id: z.ZodUUID; name: z.ZodString }>;

type GroupCreationSchema = z.ZodObject<{
  id: z.ZodUUID;
  title: z.ZodString;
  icon: OptionalText;
  description: OptionalText;
  currencyCode: z.ZodString;
  ownName: z.ZodNullable<z.ZodString>;
  participants: z.ZodArray<ParticipantRowSchema>;
}>;

/**
 * Key under which two participant names are the same, as the server compares them.
 *
 * Two names that differ only by case or by the Unicode form of their characters get the same key.
 */
export function participantNameKey(name: string): string {
  return name.trim().normalize("NFKC").toLowerCase();
}

function optionalText(maxLength: number, tooLong: () => string): OptionalText {
  return z
    .string()
    .trim()
    .max(maxLength, { error: tooLong })
    .transform((text) => (text === "" ? null : text));
}

/**
 * Adds an issue to every participant whose name is the creator's or an earlier participant's.
 *
 * Only the later of two equal names is marked, so that the user sees which one to change.
 */
function checkUniqueNames(rules: ParticipantRules, t: Translate): z.core.CheckFn<{ id: string; name: string }[]> {
  return (payload) => {
    const seen = new Set(rules.creatorName === undefined ? [] : [participantNameKey(rules.creatorName)]);

    for (const [index, participant] of payload.value.entries()) {
      const key = participantNameKey(participant.name);

      if (key !== "" && seen.has(key)) {
        payload.issues.push({
          code: "custom",
          input: participant.name,
          path: [index, "name"],
          message: t(ERROR_KEYS.nameTaken, { name: participant.name.trim() }),
        });
      }

      seen.add(key);
    }
  };
}

/**
 * The form that creates a group: its settings, and the participants created with it besides the creator's.
 *
 * Every identifier is a UUIDv7 the page generated once, so that the same form sent again names the same group and the
 * same participants. The messages are translated when a check fails, so that a change of language applies to the next
 * one.
 *
 * @param t - The translator.
 * @param rules - What the participants are compared with.
 */
export function groupCreationSchema(t: Translate, rules: ParticipantRules): GroupCreationSchema {
  const required = (): string => t(ERROR_KEYS.required);
  const maxAdded = Math.max(rules.maxParticipants - 1, 0);
  const name = z
    .string()
    .trim()
    .min(PARTICIPANT_NAME_LENGTH.min, { error: required })
    .max(PARTICIPANT_NAME_LENGTH.max, {
      error: () => t(ERROR_KEYS.nameTooLong, { max: PARTICIPANT_NAME_LENGTH.max }),
    });
  const participant: ParticipantRowSchema = PARTICIPANT_ROW.extend({ name });

  return z.object({
    id: z.uuid(),
    title: z
      .string()
      .trim()
      .min(GROUP_TITLE_LENGTH.min, { error: required })
      .max(GROUP_TITLE_LENGTH.max, { error: () => t(ERROR_KEYS.titleTooLong, { max: GROUP_TITLE_LENGTH.max }) }),
    icon: z
      .string()
      .trim()
      .max(ICON_MAX_LENGTH, { error: () => t(ERROR_KEYS.notAnEmoji) })
      .refine((icon) => icon === "" || SINGLE_EMOJI.test(icon), { error: () => t(ERROR_KEYS.notAnEmoji) })
      .transform((icon) => (icon === "" ? null : icon)),
    description: optionalText(DESCRIPTION_LENGTH.max, () =>
      t(ERROR_KEYS.descriptionTooLong, { max: DESCRIPTION_LENGTH.max }),
    ),
    currencyCode: z.string().refine((code) => isCurrencyCode(code) && !isWithdrawnCurrencyCode(code), {
      error: () => t(ERROR_KEYS.currency),
    }),
    ownName: name.nullable(),
    participants: z
      .array(participant)
      .max(maxAdded, { error: () => t(ERROR_KEYS.tooManyParticipants, { max: rules.maxParticipants }) })
      .check(checkUniqueNames(rules, t)),
  });
}

/** Values of the group form, as the user types them and as its schema parses them. */
export type GroupCreationForm = z.input<GroupCreationSchema>;
export type GroupCreationValues = z.output<GroupCreationSchema>;
