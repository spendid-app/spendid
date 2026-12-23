import { isCurrencyCode, isWithdrawnCurrencyCode } from "@spendid/core";
import { DESCRIPTION_LENGTH, GROUP_TITLE_LENGTH, ICON_MAX_LENGTH, PARTICIPANT_NAME_LENGTH } from "@spendid/shared";
import { z } from "zod";
import type { Translate } from "../auth/schemas";
import { isSingleEmoji } from "../emoji/singleEmoji";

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

/** What the form compares its participants with. */
export interface ParticipantRules {
  /** Most participants of a group on the instance. */
  readonly maxParticipants: number;
}

/** A text trimmed and optional: empty, it is `null`. */
type OptionalText = z.ZodPipe<z.ZodString, z.ZodTransform<string | null, string>>;

const PARTICIPANT_ROW = z.object({ id: z.uuid(), name: z.string() });

type ParticipantRowSchema = z.ZodObject<{ id: z.ZodUUID; name: z.ZodString }>;

type ParticipantRow = z.output<ParticipantRowSchema>;

type GroupSettingsSchema = z.ZodObject<{
  title: z.ZodString;
  icon: OptionalText;
  description: OptionalText;
  currencyCode: z.ZodString;
}>;

type GroupCreationSchema = z.ZodObject<{
  title: z.ZodString;
  icon: OptionalText;
  description: OptionalText;
  currencyCode: z.ZodString;
  meId: z.ZodNullable<z.ZodUUID>;
  participants: z.ZodArray<ParticipantRowSchema>;
}>;

/**
 * Key under which two names of participants, or of categories, are the same, as the server compares them.
 *
 * Two names that differ only by case or by the Unicode form of their characters get the same key.
 */
export function nameKey(name: string): string {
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
 * Adds an issue to every participant whose name is an earlier participant's.
 *
 * Only the later of two equal names is marked, so that the user sees which one to change.
 */
function checkUniqueNames(t: Translate): z.core.CheckFn<ParticipantRow[]> {
  return (payload) => {
    const seen = new Set<string>();

    for (const [index, participant] of payload.value.entries()) {
      const key = nameKey(participant.name);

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
 * The settings of a group: its title, its icon, its description and its currency.
 *
 * @param t - The translator.
 * @param currentCurrency - The currency the group already has, which it keeps even once withdrawn; none for a new group.
 */
export function groupSettingsSchema(t: Translate, currentCurrency?: string): GroupSettingsSchema {
  return z.object({
    title: z
      .string()
      .trim()
      .min(GROUP_TITLE_LENGTH.min, { error: () => t(ERROR_KEYS.required) })
      .max(GROUP_TITLE_LENGTH.max, { error: () => t(ERROR_KEYS.titleTooLong, { max: GROUP_TITLE_LENGTH.max }) }),
    icon: z
      .string()
      .trim()
      .max(ICON_MAX_LENGTH, { error: () => t(ERROR_KEYS.notAnEmoji) })
      .refine((icon) => icon === "" || isSingleEmoji(icon), { error: () => t(ERROR_KEYS.notAnEmoji) })
      .transform((icon) => (icon === "" ? null : icon)),
    description: optionalText(DESCRIPTION_LENGTH.max, () =>
      t(ERROR_KEYS.descriptionTooLong, { max: DESCRIPTION_LENGTH.max }),
    ),
    currencyCode: z
      .string()
      .refine((code) => code === currentCurrency || (isCurrencyCode(code) && !isWithdrawnCurrencyCode(code)), {
        error: () => t(ERROR_KEYS.currency),
      }),
  });
}

/**
 * The form that creates a group: its settings, its participants, and which of them is the creator, `null` for none.
 *
 * The identifier of a participant is a UUIDv7 the form generated once, so that the same form sent again names the same
 * participants. The messages are translated when a check fails, so that a change of language applies to the next
 * one.
 *
 * @param t - The translator.
 * @param rules - What the participants are compared with.
 */
export function groupCreationSchema(t: Translate, rules: ParticipantRules): GroupCreationSchema {
  const name = z
    .string()
    .trim()
    .min(PARTICIPANT_NAME_LENGTH.min, { error: () => t(ERROR_KEYS.required) })
    .max(PARTICIPANT_NAME_LENGTH.max, {
      error: () => t(ERROR_KEYS.nameTooLong, { max: PARTICIPANT_NAME_LENGTH.max }),
    });
  const participant: ParticipantRowSchema = PARTICIPANT_ROW.extend({ name });

  return groupSettingsSchema(t).extend({
    meId: z.uuid().nullable(),
    participants: z
      .array(participant)
      .max(rules.maxParticipants, { error: () => t(ERROR_KEYS.tooManyParticipants, { max: rules.maxParticipants }) })
      .check(checkUniqueNames(t)),
  });
}

/** Values of the group form, as the user types them and as its schema parses them. */
export type GroupCreationForm = z.input<GroupCreationSchema>;
export type GroupCreationValues = z.output<GroupCreationSchema>;

/** Values of the form of the settings of a group, as the user types them and as its schema parses them. */
export type GroupSettingsForm = z.input<GroupSettingsSchema>;
export type GroupSettingsValues = z.output<GroupSettingsSchema>;
