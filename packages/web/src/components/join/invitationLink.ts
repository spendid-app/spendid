import type { Router } from "vue-router";
import { z } from "zod";
import { ROUTE_NAMES } from "../../router/names";
import type { Translate } from "../auth/schemas";

/** Protocols of a link that a browser opens as a page. */
const WEB_PROTOCOLS: ReadonlySet<string> = new Set(["https:", "http:"]);

/** Why a text is not an invitation link of this server. */
type InvitationLinkRefusal = "notLink" | "otherServer" | "notInvitation";

/** A text read as an invitation link: the token it carries. */
interface InvitationLinkToken {
  readonly kind: "token";
  readonly token: string;
}

/** A text that is not an invitation link of this server, and why. */
interface InvitationLinkRefused {
  readonly kind: InvitationLinkRefusal;
}

/** What a text pasted as an invitation link turns out to be. */
type InvitationLinkReading = InvitationLinkToken | InvitationLinkRefused;

/** Message keys of the errors of the form that reads an invitation link. */
const ERROR_KEYS: Record<InvitationLinkRefusal | "required", string> = {
  required: "joinLink.errors.required",
  notLink: "joinLink.errors.notLink",
  otherServer: "joinLink.errors.otherServer",
  notInvitation: "joinLink.errors.notInvitation",
};

/** The URL a text writes, or `null`. `URL.parse` is newer than some of the browsers that the build targets. */
function urlOf(text: string): URL | null {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}

/**
 * Reads the token of an invitation link of this server.
 *
 * The link is the page of an invitation on the origin of this page, as `InvitationCard` writes it.
 *
 * @param text - What the user pasted.
 * @param router - The router, which tells whether the path of the link is the page of an invitation.
 * @param origin - The origin of this server.
 */
export function readInvitationLink(
  text: string,
  router: Pick<Router, "resolve">,
  origin: string = window.location.origin,
): InvitationLinkReading {
  const link = urlOf(text.trim());

  if (link === null || !WEB_PROTOCOLS.has(link.protocol)) {
    return { kind: "notLink" };
  }

  if (link.origin !== origin) {
    return { kind: "otherServer" };
  }

  const target = router.resolve(link.pathname);
  const token = target.params["token"];

  if (target.name !== ROUTE_NAMES.join || typeof token !== "string" || token === "") {
    return { kind: "notInvitation" };
  }

  return { kind: "token", token };
}

type JoinLinkSchema = z.ZodObject<{ link: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>> }>;

/**
 * The form that reads an invitation link, whose value is the token of the link.
 *
 * @param t - The translator.
 * @param read - Reads a text as an invitation link of this server.
 */
export function joinLinkSchema(t: Translate, read: (text: string) => InvitationLinkReading): JoinLinkSchema {
  return z.object({
    link: z
      .string()
      .trim()
      .min(1, { error: () => t(ERROR_KEYS.required) })
      .transform((text, context) => {
        const reading = read(text);

        if (reading.kind === "token") {
          return reading.token;
        }

        context.issues.push({ code: "custom", input: text, message: t(ERROR_KEYS[reading.kind]) });

        return z.NEVER;
      }),
  });
}

/** Values of the form that reads an invitation link, as the user types them and as its schema parses them. */
export type JoinLinkForm = z.input<JoinLinkSchema>;
export type JoinLinkValues = z.output<JoinLinkSchema>;
