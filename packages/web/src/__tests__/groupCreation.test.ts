import { schemas, type Group, type GroupCreate, type Mutation, type Participant } from "@spendid/client";
import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse, type HttpHandler } from "msw";
import { describe, expect, test, vi } from "vitest";
import enUS from "../locales/en-US.json";
import { ROUTE_NAMES } from "../router/names";
import { API_URL, errorResponse, useMockedApi } from "./support/api";
import { ITALY, mountShellAt, setWindowWidth, shellHandlers, useCleanBrowser, WIDTHS } from "./support/shell";
import { applied, batchOf, changesPage, snapshotPage } from "./support/sync";

const server = useMockedApi();
useCleanBrowser();

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

/** The participant of the creator, which the server creates with the group, named after the account. */
const ANA: Participant = {
  id: "01900000-0000-7000-8000-0000000000a1",
  name: "Ana",
  archived: false,
  linked: true,
  rev: 1,
};

/** What the mocked server received. */
interface Received {
  /** Body of each request that created a group, in order. */
  creations: GroupCreate[];
  /** Each batch of mutations sent to the new group. */
  batches: Mutation[][];
}

/** How the mocked server fails, the first time only. */
interface FirstFailures {
  creation?: boolean;
  snapshot?: boolean;
}

function groupOf(creation: GroupCreate): Group {
  return {
    ...ITALY,
    id: creation.id,
    title: creation.title,
    icon: creation.icon ?? null,
    description: creation.description ?? null,
    currencyCode: creation.currencyCode,
    participantId: ANA.id,
  };
}

/** Answers the creation of a group, its snapshot, its catch-up and its mutations, as the server does. */
function groupServer(received: Received, failures: FirstFailures = {}): HttpHandler[] {
  let created: Group | undefined;
  let creationFailed = false;
  let snapshotFailed = false;

  return [
    http.post(`${API_URL}/groups`, async ({ request }) => {
      const body = schemas.zGroupCreate.parse(await request.json());
      received.creations.push(body);

      if (failures.creation === true && !creationFailed) {
        creationFailed = true;

        return errorResponse(500, "internal_error");
      }

      created ??= groupOf(body);

      return HttpResponse.json(created, { status: 201 });
    }),
    http.get(`${API_URL}/groups/:groupId/snapshot`, ({ params }) => {
      if (created === undefined || params["groupId"] !== created.id) {
        return undefined;
      }

      if (failures.snapshot === true && !snapshotFailed) {
        snapshotFailed = true;

        return errorResponse(500, "internal_error");
      }

      return HttpResponse.json(snapshotPage(created, 1, { participants: [ANA] }));
    }),
    http.get(`${API_URL}/groups/:groupId/changes`, ({ params }) =>
      params["groupId"] === created?.id ? HttpResponse.json(changesPage(1)) : undefined,
    ),
    http.post(`${API_URL}/groups/:groupId/mutations`, async ({ request }) => {
      const batch = await batchOf(request);
      received.batches.push(batch);

      return HttpResponse.json({ results: batch.map(({ mutationId }) => applied(mutationId, 1, null)) });
    }),
  ];
}

async function mountForm(handlers: HttpHandler[]): Promise<VueWrapper> {
  setWindowWidth(WIDTHS.large);
  server.use(...handlers, ...shellHandlers());
  const { wrapper } = await mountShellAt("/groups/new");
  await vi.waitFor(() => {
    expect(wrapper.get('[data-test="creator"]').text()).toBe("Ana (me)");
  });

  return wrapper;
}

/** Adds participants to the form one after the other, each in the field that the button adds. */
async function addParticipants(wrapper: VueWrapper, names: readonly string[], index = 0): Promise<void> {
  const name = names[index];

  if (name === undefined) {
    return;
  }

  await wrapper.get('[data-test="add-participant"]').trigger("click");
  await wrapper.get(`input[name="participants.${index}.name"]`).setValue(name);
  await addParticipants(wrapper, names, index + 1);
}

async function submit(wrapper: VueWrapper): Promise<void> {
  await wrapper.get("form").trigger("submit");
  await flushPromises();
}

async function untilGroupOpens(wrapper: VueWrapper, groupId: string): Promise<void> {
  await vi.waitFor(() => {
    const route = wrapper.vm.$router.currentRoute.value;

    expect({ name: route.name, groupId: route.params["groupId"] }).toEqual({
      name: ROUTE_NAMES.groupExpenses,
      groupId,
    });
  });
}

/** Waits until the creation failed and the form can be sent again. */
async function untilAlertShows(wrapper: VueWrapper): Promise<void> {
  await vi.waitFor(() => {
    expect(wrapper.find('[role="alert"]').exists()).toBe(true);
    expect(wrapper.get('[data-test="create-group"]').attributes("disabled")).toBeUndefined();
  });
}

/** The participants that the batches created, by name, each time one was sent. */
function sentParticipants(received: Received): { id: string; name: string }[] {
  return received.batches
    .flat()
    .flatMap((mutation) =>
      mutation.type === "participant.upsert" ? [{ id: mutation.entityId, name: mutation.name }] : [],
    );
}

async function untilParticipantsSent(received: Received, count: number): Promise<void> {
  await vi.waitFor(() => {
    expect(sentParticipants(received)).toHaveLength(count);
  });
}

describe("creating a group", () => {
  test("creates the group under an identifier of the client, sends its participants through the outbox, and opens it", async () => {
    const received: Received = { creations: [], batches: [] };
    const wrapper = await mountForm(groupServer(received));

    await wrapper.get('input[name="title"]').setValue(" Lisbon ");
    await wrapper.get('input[name="icon"]').setValue("🇵🇹");
    await addParticipants(wrapper, ["Ben", "Chloé"]);
    await submit(wrapper);

    const [creation] = received.creations;
    expect(received.creations).toHaveLength(1);
    expect(creation).toEqual({
      id: expect.stringMatching(UUID_V7),
      title: "Lisbon",
      icon: "🇵🇹",
      description: null,
      currencyCode: "EUR",
    });
    await untilGroupOpens(wrapper, creation?.id ?? "");
    await untilParticipantsSent(received, 2);
    expect(sentParticipants(received)).toEqual([
      { id: expect.stringMatching(UUID_V7), name: "Ben" },
      { id: expect.stringMatching(UUID_V7), name: "Chloé" },
    ]);
  });

  test("shows the errors of the form and sends nothing", async () => {
    const received: Received = { creations: [], batches: [] };
    const wrapper = await mountForm(groupServer(received));

    await wrapper.get('input[name="icon"]').setValue("IT");
    await addParticipants(wrapper, ["Ben", "ANA", "ben"]);
    await submit(wrapper);

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.groupForm.errors.required);
    });
    expect(wrapper.text()).toContain(enUS.groupForm.errors.notAnEmoji);
    expect(wrapper.text()).toContain(enUS.groupForm.errors.nameTaken.replace("{name}", "ANA"));
    expect(wrapper.text()).toContain(enUS.groupForm.errors.nameTaken.replace("{name}", "ben"));
    expect(received.creations).toEqual([]);
  });

  test("removes a participant from the form", async () => {
    const received: Received = { creations: [], batches: [] };
    const wrapper = await mountForm(groupServer(received));

    await addParticipants(wrapper, ["Ben", "Chloe"]);
    await wrapper.get('[data-test="remove-participant"]').trigger("click");

    expect(wrapper.findAll('[data-test="participant"]')).toHaveLength(1);
    expect(wrapper.get<HTMLInputElement>('input[name="participants.0.name"]').element.value).toBe("Chloe");
  });

  test("sends a retried submission under the same identifier, which creates a single group", async () => {
    const received: Received = { creations: [], batches: [] };
    const wrapper = await mountForm(groupServer(received, { creation: true }));
    await wrapper.get('input[name="title"]').setValue("Lisbon");
    await addParticipants(wrapper, ["Ben"]);

    await submit(wrapper);
    await untilAlertShows(wrapper);
    expect(wrapper.vm.$router.currentRoute.value.name).toBe(ROUTE_NAMES.createOrJoin);

    await submit(wrapper);

    await vi.waitFor(() => {
      expect(received.creations).toHaveLength(2);
    });
    const [first, second] = received.creations;
    expect(second).toEqual(first);
    await untilGroupOpens(wrapper, first?.id ?? "");
    await untilParticipantsSent(received, 1);
  });

  test("writes the participants once when a retry follows a failure after the group was created", async () => {
    const received: Received = { creations: [], batches: [] };
    const wrapper = await mountForm(groupServer(received, { snapshot: true }));
    await wrapper.get('input[name="title"]').setValue("Lisbon");
    await addParticipants(wrapper, ["Ben", "Chloe"]);

    await submit(wrapper);
    await untilAlertShows(wrapper);
    await submit(wrapper);

    await untilGroupOpens(wrapper, received.creations[0]?.id ?? "");
    await untilParticipantsSent(received, 2);
    expect(new Set(sentParticipants(received).map(({ id }) => id)).size).toBe(2);
  });
});
