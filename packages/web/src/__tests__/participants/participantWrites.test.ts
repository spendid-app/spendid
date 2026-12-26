import { flushPromises, mount } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { describe, expect, test } from "vitest";
import { defineComponent } from "vue";
import { createMemoryHistory } from "vue-router";
import { useGroupSync } from "../../composables/groups/localGroup";
import { useOwnerActions } from "../../composables/groups/participantWrites";
import { createAppI18n } from "../../i18n";
import { dataLayer } from "../../plugins/data";
import { localDatabase } from "../../plugins/localDatabase";
import { createAppRouter } from "../../router";
import { API_URL, useMockedApi } from "../support/api";
import { BEN_USER, tripIn } from "../support/expenses";
import { emptyLocalDatabase } from "../support/localDatabase";
import { PROFILE } from "../support/shell";

const server = useMockedApi();

const GROUP = tripIn("EUR");
const GROUP_URL = `${API_URL}/groups/${GROUP.id}`;

/** The actions of the owner beside the synchronization that a screen of the group runs. */
function mountOwnerActions(): ReturnType<typeof useOwnerActions> {
  let actions: ReturnType<typeof useOwnerActions> | undefined;
  const router = createAppRouter(createMemoryHistory());
  mount(
    defineComponent({
      setup() {
        useGroupSync(GROUP.id, true);
        actions = useOwnerActions(GROUP.id);

        return () => null;
      },
    }),
    { global: { plugins: [router, dataLayer(router), localDatabase(emptyLocalDatabase()), createAppI18n()] } },
  );

  if (actions === undefined) {
    throw new Error("The component did not set up its actions.");
  }

  return actions;
}

describe("actions of the owner", () => {
  test("a request the server took stays a success when the group cannot be synchronized after it", async () => {
    let synchronizations = 0;
    server.use(
      http.get(`${API_URL}/users/me`, () => HttpResponse.json(PROFILE)),
      http.get(`${GROUP_URL}/snapshot`, () => {
        synchronizations += 1;

        return HttpResponse.error();
      }),
      http.post(`${GROUP_URL}/invitation/regenerate`, () => HttpResponse.json({ token: "fresh" })),
      http.delete(`${GROUP_URL}/members/:userId`, () => new HttpResponse(null, { status: 204 })),
    );
    const actions = mountOwnerActions();
    await flushPromises();

    await expect(actions.regenerateInvitation()).resolves.toBe(true);
    await expect(actions.removeMember(BEN_USER)).resolves.toBe(true);
    expect(synchronizations).toBeGreaterThan(1);
  });
});
