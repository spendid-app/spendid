import type { InvitationJoin, Participant } from "@spendid/client";
import { z } from "zod";
import type { Translate } from "../auth/schemas";
import { isNameTaken } from "../participants/participants";
import { participantNameSchema } from "../participants/schemas";

/** Choice of the form that creates a participant, in place of the identifier of a free one. */
export const NEW_PARTICIPANT = "new";

/** Choice of the form that joins the group as none of its participants. */
export const NO_PARTICIPANT = "none";

type JoinSchema = z.ZodObject<{ choice: z.ZodString; name: z.ZodString }>;

/**
 * The form that joins a group: a free participant, the name of a new one, or none.
 *
 * The name is only checked when the choice is {@link NEW_PARTICIPANT}. Only the names of the free participants are known
 * here: the server checks the others.
 *
 * @param t - The translator.
 * @param participants - The free participants of the group.
 */
export function joinSchema(t: Translate, participants: readonly Participant[]): JoinSchema {
  const named = participantNameSchema(t, (name) => isNameTaken(participants, name));

  return z
    .object({ choice: z.string().min(1, { error: () => t("join.choiceRequired") }), name: z.string().trim() })
    .check((payload) => {
      if (payload.value.choice === NEW_PARTICIPANT) {
        payload.issues.push(
          ...(named.safeParse({ name: payload.value.name }).error?.issues ?? []).map(({ path, message }) => ({
            code: "custom" as const,
            input: payload.value.name,
            path,
            message,
          })),
        );
      }
    });
}

/** Values of the join form, as the user types them and as its schema parses them. */
export type JoinForm = z.input<JoinSchema>;
export type JoinValues = z.output<JoinSchema>;

/** What the server receives for the values of the form. */
export function invitationJoinOf({ choice, name }: JoinValues): InvitationJoin {
  switch (choice) {
    case NEW_PARTICIPANT:
      return { newParticipantName: name };
    case NO_PARTICIPANT:
      return { withoutParticipant: true };
    default:
      return { participantId: choice };
  }
}
