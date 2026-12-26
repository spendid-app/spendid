import { useMutation, useQuery } from "@pinia/colada";
import { deleteAccountMutation, listGroupsQuery } from "@spendid/client";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { delay, http, HttpResponse } from "msw";
import { afterEach, describe, expect, test, vi } from "vitest";
import { defineComponent, h, type Component } from "vue";
import { KNOWN_ACCOUNT_STORAGE_KEY } from "../../config/account";
import { PERSISTENT_TOAST_DURATION_MS } from "../../config/toasts";
import { useToasts } from "../../composables/shell/toasts";
import enUS from "../../locales/en-US.json";
import { REDIRECT_QUERY, ROUTE_NAMES } from "../../router/names";
import { usePreferencesStore } from "../../stores/preferences";
import {
  API_URL,
  PROBE_PATH,
  errorResponse,
  mountAppAt,
  serverInfo,
  serverInfoHandler,
  useMockedApi,
} from "../support/api";
import {
  PAGE_ALERT,
  clearToasts,
  closeToast,
  toastDurations,
  toastElements,
  toastTexts,
  untilOnlyToastIs,
  untilToastOf,
} from "../support/toasts";

/** The translation of a failure, whatever the locale of the application has translated so far. */
const { TRANSLATED_FAILURE } = vi.hoisted(() => ({ TRANSLATED_FAILURE: "Translated failure." }));

vi.mock("../../locales/fr-FR.json", () => ({
  default: { errors: { codes: { invalidRequest: TRANSLATED_FAILURE } } },
}));

const server = useMockedApi();

enableAutoUnmount(afterEach);
afterEach(async () => {
  localStorage.clear();
  await clearToasts();
});

/** Makes the browser one where an account signed in earlier. */
function rememberAccount(): void {
  localStorage.setItem(KNOWN_ACCOUNT_STORAGE_KEY, "true");
}

const GROUPS_URL = `${API_URL}/groups`;

/** A page that lists the groups as soon as it opens. */
const QueryProbe: Component = defineComponent(function QueryProbe() {
  useQuery(() => listGroupsQuery());

  return () => h("p", "probe");
});

/** A page that lists the groups and sends a mutation as soon as it opens, and tells when the mutation failed. */
function queryAndMutationProbe(onFailure: () => void): Component {
  return defineComponent(function QueryAndMutationProbe() {
    useQuery(() => listGroupsQuery());
    const { mutateAsync } = useMutation(deleteAccountMutation());
    mutateAsync({}).catch(onFailure);

    return () => h("p", "probe");
  });
}

/** A page that sends a mutation as soon as it opens. */
const MutationProbe: Component = defineComponent(function MutationProbe() {
  const { mutate } = useMutation(deleteAccountMutation());
  mutate({});

  return () => h("p", "probe");
});

describe("the toast of a failure", () => {
  test("shows the message of a code of the error catalogue", async () => {
    server.use(http.get(GROUPS_URL, () => errorResponse(403, "forbidden")));
    await mountAppAt(QueryProbe);

    await untilOnlyToastIs(enUS.errors.codes.forbidden);
  });

  test("tells which address to open when the page is not at that of the server", async () => {
    server.use(http.get(GROUPS_URL, () => errorResponse(403, "origin_not_allowed")));
    await mountAppAt(QueryProbe);

    const help = enUS.errors.wrongAddressHelp.replace("{address}", window.location.origin);
    await untilOnlyToastIs(`${enUS.errors.codes.originNotAllowed} ${help}`);
  });

  test("tells in the page, for good, that the server runs another version, and blames it for a failure", async () => {
    server.use(
      serverInfoHandler(serverInfo({ version: "999.0.0" })),
      http.delete(`${API_URL}/users/me`, async () => {
        await delay();

        return errorResponse(400, "invalid_request");
      }),
    );
    const { wrapper } = await mountAppAt(MutationProbe);

    await vi.waitFor(() => {
      expect(wrapper.get(PAGE_ALERT).text()).toBe(enUS.errors.outdated);
    });
    expect(wrapper.find(`${PAGE_ALERT} button`).exists()).toBe(false);
    await untilOnlyToastIs(enUS.errors.outdated);
  });

  test("blames the version of the server once it is known, for a failure that came before", async () => {
    const description = Promise.withResolvers<void>();
    server.use(
      http.get(`${API_URL}/server`, async () => {
        await description.promise;

        return HttpResponse.json(serverInfo({ version: "999.0.0" }));
      }),
      http.delete(`${API_URL}/users/me`, () => errorResponse(400, "invalid_request")),
    );
    await mountAppAt(MutationProbe);
    await untilOnlyToastIs(enUS.errors.codes.invalidRequest);

    description.resolve();

    await untilOnlyToastIs(enUS.errors.outdated);
  });

  test("follows the language of the application", async () => {
    server.use(http.delete(`${API_URL}/users/me`, () => errorResponse(400, "invalid_request")));
    const { wrapper } = await mountAppAt(MutationProbe);
    await untilOnlyToastIs(enUS.errors.codes.invalidRequest);

    usePreferencesStore(wrapper.vm.$pinia).localePreference = "fr-FR";

    await untilOnlyToastIs(TRANSLATED_FAILURE);
  });

  test("leaves Escape to the page once newer toasts took its place", async () => {
    server.use(http.delete(`${API_URL}/users/me`, () => errorResponse(400, "invalid_request")));
    const { wrapper } = await mountAppAt(MutationProbe);
    await untilOnlyToastIs(enUS.errors.codes.invalidRequest);
    const { showToast } = wrapper.vm.$.appContext.app.runWithContext(() => useToasts());
    const newer = ["One", "Two", "Three", "Four", "Five"];
    for (const title of newer) {
      showToast({ type: "info", title });
    }
    await vi.waitFor(() => {
      expect(toastTexts()).toEqual(newer);
    });
    const onKeydown = vi.fn();
    document.addEventListener("keydown", onKeydown, { once: true });

    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

    expect(onKeydown).toHaveBeenCalledOnce();
  });

  test("shows nothing when a loading page is left", async () => {
    let requested = false;
    server.use(
      http.get(GROUPS_URL, async () => {
        requested = true;
        await delay("infinite");
      }),
    );
    const { wrapper, router } = await mountAppAt(QueryProbe);
    await vi.waitFor(() => {
      expect(requested).toBe(true);
    });
    router.addRoute({ path: "/elsewhere", component: defineComponent(() => () => h("p", "elsewhere")) });

    await router.push("/elsewhere");
    await flushPromises();

    expect(wrapper.text()).toContain("elsewhere");
    expect(toastTexts()).toEqual([]);
  });

  test("sends a user whose session was lost to the sign-in page, then back, and says why in a toast", async () => {
    rememberAccount();
    server.use(http.get(GROUPS_URL, () => errorResponse(401, "unauthenticated")));
    const { router } = await mountAppAt(QueryProbe);

    await vi.waitFor(() => {
      expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.signIn);
    });
    expect(router.currentRoute.value.query[REDIRECT_QUERY]).toBe(PROBE_PATH);
    await untilToastOf("warning");
  });

  test("sends a browser that never had an account to the sign-in page, without a word of a lost session", async () => {
    server.use(http.get(GROUPS_URL, () => errorResponse(401, "unauthenticated")));
    const { router } = await mountAppAt(QueryProbe);

    await vi.waitFor(() => {
      expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.signIn);
    });
    await flushPromises();
    expect(router.currentRoute.value.query[REDIRECT_QUERY]).toBe(PROBE_PATH);
    expect(toastElements()).toHaveLength(0);
  });

  test("shows one toast when a later request finds the session lost too", async () => {
    rememberAccount();
    // Leaving the page cancels its reads, not its writes: a late refusal is that of a mutation.
    const lateAnswer = Promise.withResolvers<Response>();
    const onFailure = vi.fn();
    server.use(
      http.get(GROUPS_URL, () => errorResponse(401, "unauthenticated")),
      http.delete(`${API_URL}/users/me`, () => lateAnswer.promise),
    );
    await mountAppAt(queryAndMutationProbe(onFailure));
    await untilToastOf("warning");
    expect(onFailure).not.toHaveBeenCalled();

    lateAnswer.resolve(errorResponse(401, "unauthenticated"));

    await vi.waitFor(() => {
      expect(onFailure).toHaveBeenCalledOnce();
    });
    await flushPromises();
    expect(toastElements()).toHaveLength(1);
  });

  test("reports the failure of a mutation", async () => {
    server.use(http.delete(`${API_URL}/users/me`, () => errorResponse(409, "name_taken")));
    await mountAppAt(MutationProbe);

    await untilOnlyToastIs(enUS.errors.codes.nameTaken);
  });

  test("sends a failing request once, with the session cookie", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    server.use(http.get(GROUPS_URL, () => HttpResponse.error()));
    await mountAppAt(QueryProbe);

    await untilOnlyToastIs(enUS.errors.unreachable);
    const groupCalls = fetchSpy.mock.calls.filter(([url]) => url === GROUPS_URL);
    expect(groupCalls.map(([, init]) => init?.credentials)).toEqual(["include"]);
  });

  test("stays until the user closes it", async () => {
    server.use(http.get(GROUPS_URL, () => errorResponse(404, "not_found")));
    await mountAppAt(QueryProbe);
    await untilOnlyToastIs(enUS.errors.codes.notFound);
    expect(toastDurations()).toEqual([PERSISTENT_TOAST_DURATION_MS]);

    closeToast(toastElements()[0]);

    await vi.waitFor(() => {
      expect(toastTexts()).toEqual([]);
    });
  });
});
