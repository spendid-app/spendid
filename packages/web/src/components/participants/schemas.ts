import { PARTICIPANT_NAME_LENGTH } from "@spendid/shared";
import { z } from "zod";
import type { Translate } from "../auth/schemas";

/** Message keys of the errors that the participant forms show before they write anything. */
const ERROR_KEYS = {
  required: "participants.errors.required",
  nameTooLong: "participants.errors.nameTooLong",
  nameTaken: "participants.errors.nameTaken",
} as const;

type ParticipantNameSchema = z.ZodObject<{ name: z.ZodString }>;

/**
 * The form that names a participant: to add it, rename it, or reactivate it under another name.
 *
 * @param t - The translator.
 * @param isTaken - Whether another active participant of the group already has a name.
 */
export function participantNameSchema(t: Translate, isTaken: (name: string) => boolean): ParticipantNameSchema {
  return z.object({
    name: z
      .string()
      .trim()
      .min(PARTICIPANT_NAME_LENGTH.min, { error: () => t(ERROR_KEYS.required) })
      .max(PARTICIPANT_NAME_LENGTH.max, {
        error: () => t(ERROR_KEYS.nameTooLong, { max: PARTICIPANT_NAME_LENGTH.max }),
      })
      .refine((name) => !isTaken(name), { error: (issue) => t(ERROR_KEYS.nameTaken, { name: String(issue.input) }) }),
  });
}

/** Values of a participant form, as the user types them and as its schema parses them. */
export type ParticipantNameForm = z.input<ParticipantNameSchema>;
export type ParticipantNameValues = z.output<ParticipantNameSchema>;
