import { useMutation, useQuery } from "@pinia/colada";
import { deleteAccountMutation, listGroupsQuery } from "@spendid/client";
import { enableAutoUnmount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { delay, http, HttpResponse } from "msw";
import { afterEach, describe, expect, test, vi } from "vitest";
import { defineComponent, h, type Component } from "vue";
import { TOAST_STYLES } from "../../config/toasts";
import enUS from "../../locales/en-US.json";
import { REDIRECT_QUERY, ROUTE_NAMES } from "../../router/names";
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
  iconMarkup,
  toastDurations,
  toastElements,
  toastIconMarkup,
  untilToastOf,
} from "../support/toasts";

const server = useMockedApi();

enableAutoUnmount(afterEach);
afterEach(clearToasts);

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

async function alertText(wrapper: VueWrapper): Promise<string> {
  await vi.waitFor(() => {
    expect(wrapper.find(PAGE_ALERT).exists()).toBe(true);
  });

  return wrapper.get(PAGE_ALERT).text();
}

describe("ApiErrorAlert", () => {
  test("shows the message of a code of the error catalogue", async () => {
    server.use(http.get(GROUPS_URL, () => errorResponse(403, "forbidden")));
    const { wrapper } = await mountAppAt(QueryProbe);

    expect(await alertText(wrapper)).toContain(enUS.errors.codes.forbidden);
  });

  test("shows the generic message for a code that a later server added", async () => {
    server.use(http.get(GROUPS_URL, () => errorResponse(409, "code_of_a_later_server")));
    const { wrapper } = await mountAppAt(QueryProbe);

    expect(await alertText(wrapper)).toContain(enUS.errors.unexpected);
  });

  test("reports an unreachable server when the network fails", async () => {
    server.use(http.get(GROUPS_URL, () => HttpResponse.error()));
    const { wrapper } = await mountAppAt(QueryProbe);

    expect(await alertText(wrapper)).toContain(enUS.errors.unreachable);
  });

  test("reports an unreachable server when a proxy answers without it", async () => {
    server.use(http.get(GROUPS_URL, () => new HttpResponse("<html>Bad gateway</html>", { status: 502 })));
    const { wrapper } = await mountAppAt(QueryProbe);

    expect(await alertText(wrapper)).toContain(enUS.errors.unreachable);
  });

  test("reports an outdated version when the server refuses the client", async () => {
    server.use(http.get(GROUPS_URL, () => errorResponse(426, "client_too_old")));
    const { wrapper } = await mountAppAt(QueryProbe);

    expect(await alertText(wrapper)).toContain(enUS.errors.outdated);
  });

  test("reports an outdated version when the server runs another version", async () => {
    server.use(serverInfoHandler(serverInfo({ version: "999.0.0" })));
    const { wrapper } = await mountAppAt(defineComponent(() => () => h("p", "probe")));

    expect(await alertText(wrapper)).toContain(enUS.errors.outdated);
    expect(wrapper.find('[role="alert"] button').exists()).toBe(false);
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
    expect(wrapper.find(PAGE_ALERT).exists()).toBe(false);
  });

  test("sends a user whose session was lost to the sign-in page, then back, and says why in a toast", async () => {
    server.use(http.get(GROUPS_URL, () => errorResponse(401, "unauthenticated")));
    const { wrapper, router } = await mountAppAt(QueryProbe);

    await vi.waitFor(() => {
      expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.signIn);
    });
    expect(router.currentRoute.value.query[REDIRECT_QUERY]).toBe(PROBE_PATH);
    expect(wrapper.get("h1").text()).toBe(enUS.auth.signInTitle);
    await vi.waitFor(() => {
      expect(toastElements()).toHaveLength(1);
    });
    const [toast] = toastElements();
    expect(toast?.textContent).toContain(enUS.toasts.sessionLost.title);
    expect(toast?.textContent).toContain(enUS.toasts.sessionLost.description);
    expect(toastIconMarkup(toast)).toBe(await iconMarkup(TOAST_STYLES.warning.icon));
    expect(wrapper.find(PAGE_ALERT).exists()).toBe(false);
  });

  test("shows one toast when a later request finds the session lost too", async () => {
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
    expect(toastDurations()).toEqual([TOAST_STYLES.warning.durationMs]);
  });

  test("reports the failure of a mutation", async () => {
    server.use(http.delete(`${API_URL}/users/me`, () => errorResponse(409, "name_taken")));
    const { wrapper } = await mountAppAt(MutationProbe);

    expect(await alertText(wrapper)).toContain(enUS.errors.codes.nameTaken);
  });

  test("sends a failing request once, with the session cookie", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    server.use(http.get(GROUPS_URL, () => HttpResponse.error()));
    const { wrapper } = await mountAppAt(QueryProbe);

    expect(await alertText(wrapper)).toContain(enUS.errors.unreachable);
    const groupCalls = fetchSpy.mock.calls.filter(([url]) => url === GROUPS_URL);
    expect(groupCalls.map(([, init]) => init?.credentials)).toEqual(["include"]);
    fetchSpy.mockRestore();
  });

  test("hides a failure once the user dismisses it", async () => {
    server.use(http.get(GROUPS_URL, () => errorResponse(404, "not_found")));
    const { wrapper } = await mountAppAt(QueryProbe);
    await alertText(wrapper);

    await wrapper.get('[role="alert"] button').trigger("click");

    expect(wrapper.find(PAGE_ALERT).exists()).toBe(false);
  });
});
