import { mount } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import { defineComponent, h } from "vue";
import { createMemoryHistory, type Router } from "vue-router";
import { usePageFailures } from "../../composables/shell/pageFailures";
import enUS from "../../locales/en-US.json";
import { dataLayer } from "../../plugins/data";
import { createAppRouter } from "../../router";
import { PageLoadError } from "../../router/pages";
import { useApiErrorStore } from "../../stores/apiErrors";
import { API_URL, mountAppAt, PROBE_PATH, useMockedApi } from "../support/api";
import { useCleanBrowser } from "../support/shell";
import { untilOnlyToastIs } from "../support/toasts";

const server = useMockedApi();
useCleanBrowser();

/** Path of a page whose file cannot be loaded. */
const MISSING_PATH = "/missing";

const Probe = defineComponent(() => () => h("p", "probe"));

const unreachableServer = http.get(`${API_URL}/server`, () => HttpResponse.error());

function addMissingPage(router: Router): void {
  router.addRoute({
    path: MISSING_PATH,
    component: async () => await Promise.reject(new PageLoadError(new TypeError("Failed to fetch."))),
  });
}

/** What an application did about a page that it could not load. */
interface Outcome {
  /** The addresses where it was loaded again. */
  reloads: string[];
  errors: ReturnType<typeof useApiErrorStore>;
}

/** Opens the missing page after another one, or as the first page of the application. */
async function openMissingPage(previous?: string): Promise<Outcome> {
  const reloads: string[] = [];
  const router = createAppRouter(createMemoryHistory());
  router.addRoute({ path: PROBE_PATH, component: Probe });
  addMissingPage(router);

  if (previous !== undefined) {
    await router.push(previous);
  }

  const wrapper = mount(
    defineComponent(() => {
      usePageFailures((address) => reloads.push(address));

      return () => null;
    }),
    { global: { plugins: [router, dataLayer(router)] } },
  );
  await router.push(`${MISSING_PATH}?tab=photo`).catch(() => undefined);

  return { reloads, errors: useApiErrorStore(wrapper.vm.$pinia) };
}

describe("a page whose file cannot be loaded", () => {
  test("leaves the page as it is without the server, and says that it cannot be reached", async () => {
    server.use(unreachableServer);
    const { wrapper, router } = await mountAppAt(Probe);
    addMissingPage(router);

    await router.push(MISSING_PATH).catch(() => undefined);

    await untilOnlyToastIs(enUS.errors.unreachable);
    expect(wrapper.text()).toContain("probe");
    expect(router.currentRoute.value.fullPath).toBe(PROBE_PATH);
  });

  test("loads the application again at its address when the server answers", async () => {
    const { reloads, errors } = await openMissingPage(PROBE_PATH);

    await vi.waitFor(() => {
      expect(reloads).toEqual([`${MISSING_PATH}?tab=photo`]);
    });
    expect(errors.failure).toBeNull();
  });

  test("does not load the application again and again for its first page", async () => {
    const { reloads, errors } = await openMissingPage();

    await vi.waitFor(() => {
      expect(errors.failure).toEqual({ kind: "unexpected" });
    });
    expect(reloads).toEqual([]);
  });
});
