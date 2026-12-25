import type { FormSubmitEvent } from "@nuxt/ui";
import { computed, readonly, shallowRef, type ComputedRef, type Ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { sendConfirmationLink, type AuthFailure } from "../../api/auth";
import type { EmailValues } from "../../components/auth/schemas";
import { ROUTE_NAMES } from "../../router/names";
import { redirectQueryOf } from "../../router/redirect";
import { useAuthSubmit } from "./authSubmit";

/** What asks the server for the link that confirms the address of an account. */
interface ConfirmationLink {
  /** Address of the page that the link opens, which a sign-up gives too; it keeps the page to return to. */
  pageUrl: ComputedRef<string>;
  /** Address that a new link was asked for, `null` until then. */
  sentTo: Readonly<Ref<string | null>>;
  /** True while the request runs. */
  pending: Readonly<Ref<boolean>>;
  /** Why the last request failed. */
  failure: Readonly<Ref<AuthFailure | null>>;
  /** Handles the submission of the form that asks for the address. */
  submit: (event: FormSubmitEvent<EmailValues>) => Promise<void>;
  /** Asks for a new link to an address that the page already knows. */
  sendTo: (email: string) => Promise<void>;
  /** Forgets the last request, once the user does something else. */
  dismiss: () => void;
}

/** Asks for another confirmation link, from the pages where an account learns that its address is not confirmed. */
export function useConfirmationLink(): ConfirmationLink {
  const router = useRouter();
  const route = useRoute();
  const pageUrl = computed(() => {
    const page = router.resolve({ name: ROUTE_NAMES.confirmEmail, query: redirectQueryOf(route.query) });

    return new URL(page.href, window.location.origin).href;
  });
  const sentTo = shallowRef<string | null>(null);

  const request = useAuthSubmit(
    async ({ email }: EmailValues) => {
      await sendConfirmationLink(email, pageUrl.value);
    },
    (_answer, { email }) => {
      sentTo.value = email;
    },
  );

  function dismiss(): void {
    sentTo.value = null;
    request.dismiss();
  }

  return {
    pageUrl,
    sentTo: readonly(sentTo),
    pending: request.pending,
    failure: request.failure,
    submit: request.submit,
    sendTo: async (email) => {
      await request.send({ email });
    },
    dismiss,
  };
}
