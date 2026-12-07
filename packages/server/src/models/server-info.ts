import { z } from "@hono/zod-openapi";
import { REGISTRATION_MODES } from "../utils/vars";

/** Push services a server can deliver notifications through. */
const PUSH_PROVIDERS = ["webpush", "unifiedpush", "fcm"] as const;

/** Push service a server can deliver notifications through, one of {@link PUSH_PROVIDERS}. */
export type PushProvider = (typeof PUSH_PROVIDERS)[number];

const limitSchema = z.number().int().positive();

/** Response body of `GET /v1/server`. */
export const serverInfoSchema = z
  .object({
    version: z.string().openapi({
      description: "Version of the server, as `major.minor.patch`.",
      example: "0.1.0",
    }),
    registration: z.enum(REGISTRATION_MODES).openapi({
      description:
        "open: anyone can sign up. invite: signing up needs the INVITE_CODE of the instance or a valid group " +
        "invitation link. closed: nobody can sign up, not even with an invitation link.",
    }),
    pushProviders: z
      .array(z.enum(PUSH_PROVIDERS))
      .openapi({ description: "Push services the server delivers through." }),
    limits: z
      .object({
        participantsPerGroup: limitSchema,
        expensesPerGroup: limitSchema,
        categoriesPerGroup: limitSchema.openapi({
          description: "Most categories per group, the same on every instance.",
        }),
        photosPerExpense: limitSchema,
        photoBytes: limitSchema,
      })
      .openapi({ description: "Effective limits of the instance; a photo in bytes." }),
    minClientVersion: z
      .string()
      .nullable()
      .openapi({
        description:
          "Oldest version of the mobile app that the synchronization routes accept, as `major.minor.patch`; null " +
          "when every version is accepted.",
        example: "1.4.0",
      }),
  })
  .openapi("ServerInfo");

/** Response body of `GET /v1/server`. */
export type ServerInfo = z.infer<typeof serverInfoSchema>;

/** Who may sign up on the server, one of {@link REGISTRATION_MODES}. */
export type RegistrationMode = ServerInfo["registration"];
