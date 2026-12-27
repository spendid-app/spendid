import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { defineComponent, h, type ShallowRef } from "vue";
import { createMemoryHistory, createRouter, RouterView, type Router } from "vue-router";
import { useAddressState } from "../../composables/shell/addressState";
import { SEARCH_ADDRESS_DEBOUNCE_MS } from "../../config/filters";
import { SEARCH_PARAMETER, valueOf } from "../../lib/addressQuery";

const LIST = "list";
const EMPTY = defineComponent({ render: () => h("p") });

/** Opens a list whose search is kept in its address, and which stays mounted under the other pages. */
async function openList(path: string): Promise<{ router: Router; search: ShallowRef<string> }> {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/", name: LIST, component: EMPTY },
      { path: "/item", name: "item", component: EMPTY },
    ],
  });
  await router.push(path);
  let search: ShallowRef<string> | undefined;
  mount(
    defineComponent({
      setup() {
        search = useAddressState<string>(
          {
            parameters: [SEARCH_PARAMETER],
            read: (query) => valueOf(query, SEARCH_PARAMETER),
            write: (value): Record<string, string> => (value === "" ? {} : { [SEARCH_PARAMETER]: value }),
          },
          ({ name }) => name === LIST,
        );

        return () => h(RouterView);
      },
    }),
    { global: { plugins: [router] } },
  );

  if (search === undefined) {
    throw new Error("The list is not set up.");
  }

  return { router, search };
}

describe("state kept in the address", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test("keeps the parameters that it does not own", async () => {
    const { router, search } = await openList("/?dialog=invite");

    search.value = "port";
    await vi.advanceTimersByTimeAsync(SEARCH_ADDRESS_DEBOUNCE_MS);
    await flushPromises();

    expect(router.currentRoute.value.query).toEqual({ dialog: "invite", q: "port" });
  });

  test("writes what was typed just before another page opened, once back on its own", async () => {
    const { router, search } = await openList("/");

    search.value = "port";
    await flushPromises();
    await router.push("/item");
    await vi.advanceTimersByTimeAsync(SEARCH_ADDRESS_DEBOUNCE_MS);
    expect(router.currentRoute.value.fullPath).toBe("/item");

    await router.push("/");
    await flushPromises();

    expect(search.value).toBe("port");
    expect(router.currentRoute.value.fullPath).toBe("/?q=port");
  });
});
