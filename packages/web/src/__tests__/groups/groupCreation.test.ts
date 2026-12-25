import { useMutationCache } from "@pinia/colada";
import {
  schemas,
  type Change,
  type Group,
  type GroupCreate,
  type Mutation,
  type MutationResult,
  type Participant,
} from "@spendid/client";
import { flushPromises, type DOMWrapper, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse, type HttpHandler } from "msw";
import { describe, expect, test, vi } from "vitest";
import TooltipButton from "../../components/TooltipButton.vue";
import enUS from "../../locales/en-US.json";
import { ROUTE_NAMES } from "../../router/names";
import { ACCOUNT_HEADER } from "../../config/api";
import { useApiErrorStore } from "../../stores/apiErrors";
import { AccountChangedError } from "../../sync/accountChange";
import type { LocalDatabase } from "../../sync/database";
import { API_URL, errorResponse, useMockedApi } from "../support/api";
import { ANA_USER, BEN_USER } from "../support/expenses";
import { emptyLocalDatabase } from "../support/localDatabase";
import { typeThenPress } from "../support/press";
import {
  ITALY,
  mountShellAt,
  PROFILE,
  setWindowWidth,
  shellHandlers,
  untilGroupShown,
  useCleanBrowser,
  WIDTHS,
} from "../support/shell";
import { applied, batchOf, changesPage, changesQueryOf, participantChange, snapshotPage } from "../support/sync";
import { screen, submit } from "../support/screen";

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
  /** Each change of the participant of the creator: the one they became, `null` for none. */
  links?: (string | null)[];
}

/** How the mocked server fails, the first time only. */
interface FirstFailures {
  creation?: boolean;
  /** The group is created, but the answer says that it failed, as when the response is lost. */
  response?: boolean;
  snapshot?: boolean;
  /** The creator is linked to a participant, but the answer says that it failed, as when the response is lost. */
  link?: boolean;
}

function groupOf(creation: GroupCreate): Group {
  return {
    ...ITALY,
    id: creation.id,
    title: creation.title,
    icon: creation.icon ?? null,
    description: creation.description ?? null,
    currencyCode: creation.currencyCode,
    participantId: creation.withoutParticipant === true ? null : ANA.id,
  };
}

/** The log entry that a mutation of a participant writes, `undefined` for a mutation of anything else. */
function loggedChange(seq: number, mutation: Mutation): Change | undefined {
  if (mutation.type === "participant.upsert") {
    return participantChange(seq, { ...ANA, id: mutation.entityId, name: mutation.name, linked: false });
  }

  return mutation.type === "participant.delete"
    ? { ...participantChange(seq, { ...ANA, id: mutation.entityId }), op: "delete", data: null }
    : undefined;
}

/** Answers the creation of a group, its snapshot, its catch-up and its mutations, as the server does. */
function groupServer(received: Received, failures: FirstFailures = {}): HttpHandler[] {
  let created: Group | undefined;
  /** Whether the server created the participant of the creator, who may have been unlinked from it since. */
  let withCreator = false;
  let creationFailed = false;
  let responseFailed = false;
  let snapshotFailed = false;
  let linkFailed = false;
  /** Changes of the participants since the creation of the group, which is the first entry of the log. */
  const changes: Change[] = [];

  function apply(mutation: Mutation): MutationResult {
    const seq = changes.length + 2;
    const change = loggedChange(seq, mutation);

    if (change === undefined) {
      return applied(mutation.mutationId, 1, null);
    }

    changes.push(change);

    return applied(mutation.mutationId, 1, seq);
  }

  return [
    http.post(`${API_URL}/groups`, async ({ request }) => {
      const body = schemas.zGroupCreate.parse(await request.json());
      received.creations.push(body);

      if (failures.creation === true && !creationFailed) {
        creationFailed = true;

        return errorResponse(500, "internal_error");
      }

      created ??= groupOf(body);
      withCreator ||= created.participantId !== null;

      if (failures.response === true && !responseFailed) {
        responseFailed = true;

        return errorResponse(500, "internal_error");
      }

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

      return HttpResponse.json(snapshotPage(created, 1, { participants: withCreator ? [ANA] : [] }));
    }),
    http.put(`${API_URL}/groups/:groupId/members/me/participant`, async ({ request }) => {
      const { participantId } = schemas.zMemberParticipant.parse(await request.json());
      received.links?.push(participantId);
      created = created === undefined ? undefined : { ...created, participantId };

      if (failures.link === true && !linkFailed) {
        linkFailed = true;

        return errorResponse(500, "internal_error");
      }

      return new HttpResponse(null, { status: 204 });
    }),
    http.delete(`${API_URL}/groups/:groupId/members/me/participant`, () => {
      received.links?.push(null);
      created = created === undefined ? undefined : { ...created, participantId: null };

      return new HttpResponse(null, { status: 204 });
    }),
    http.get(`${API_URL}/groups/:groupId/changes`, ({ params, request }) => {
      const { since } = changesQueryOf(request);

      return params["groupId"] === created?.id
        ? HttpResponse.json(
            changesPage(
              changes.length + 1,
              changes.filter(({ seq }) => seq > since),
            ),
          )
        : undefined;
    }),
    http.post(`${API_URL}/groups/:groupId/mutations`, async ({ request }) => {
      const batch = await batchOf(request);
      received.batches.push(batch);

      return HttpResponse.json({ results: batch.map(apply) });
    }),
  ];
}

async function mountForm(handlers: HttpHandler[], database?: LocalDatabase): Promise<VueWrapper> {
  setWindowWidth(WIDTHS.large);
  server.use(...handlers, ...shellHandlers());
  const { wrapper } = await mountShellAt("/groups/new", undefined, database);
  await vi.waitFor(() => {
    expect(screen().get<HTMLInputElement>('input[name="participants.0.name"]').element.value).toBe("Ana");
  });

  return wrapper;
}

/** Adds participants to the form one after the other, each in the field that the button adds. */
async function addParticipants(names: readonly string[], index = 0): Promise<void> {
  /* The first row is the creator's, which the form opens with. */
  const name = names[index];

  if (name === undefined) {
    return;
  }

  await screen().get('[data-test="add-participant"]').trigger("click");
  await screen()
    .get(`input[name="participants.${index + 1}.name"]`)
    .setValue(name);
  await addParticipants(names, index + 1);
}

async function pickIcon(query: string, character: string, name: string): Promise<void> {
  await screen().get('[data-test="emoji-picker"]').trigger("click");
  await vi.waitFor(() => {
    expect(screen().find('[data-test="emoji"]').exists()).toBe(true);
  });
  await screen().get('input[data-test="emoji-search"]').setValue(query);
  await screen().get(`[data-test="emoji"][aria-label="${name}"]`).trigger("click");
  expect(screen().get('[data-test="emoji-picker"] [aria-hidden="true"]').text()).toBe(character);
  await vi.waitFor(() => {
    expect(screen().get('[data-test="emoji-picker"]').attributes("aria-label")).toBe(`Icon (${name})`);
  });
}

/** The button that removes a participant from the form, by the place of its row. */
function removeButton(index: number): DOMWrapper<Element> | undefined {
  return screen().findAll('[data-test="remove-participant"]')[index];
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
async function untilAlertShows(): Promise<void> {
  await vi.waitFor(() => {
    expect(screen().find('[role="alert"]').exists()).toBe(true);
    expect(screen().get('[data-test="create-group"]').attributes("disabled")).toBeUndefined();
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

/** Creates a group without its creator, who then says that they are its participant: the answer is lost. */
async function loseLink(received: Received): Promise<VueWrapper> {
  const wrapper = await mountForm(groupServer(received, { response: true, link: true }));
  await screen().get('input[name="title"]').setValue("Lisbon");
  await screen().get('[data-test="me"]').trigger("click");
  await submit();
  await untilAlertShows();

  await screen().get('[data-test="select-me"]').trigger("click");
  await submit();
  await vi.waitFor(() => {
    expect(received.links).toHaveLength(1);
  });
  await untilAlertShows();
  await addParticipants(["Ben"]);

  return wrapper;
}

/** Types a name already taken, then presses the button that adds a participant, without a click yet. */
async function leaveTakenNameByPress(): Promise<void> {
  await mountForm(groupServer({ creations: [], batches: [] }));
  await addParticipants([""]);
  await typeThenPress(
    screen().get<HTMLInputElement>('input[name="participants.1.name"]'),
    "ana",
    screen().get('[data-test="add-participant"]'),
  );
}

describe("creating a group", () => {
  test("creates the group under an identifier of the client, sends its participants through the outbox, and opens it", async () => {
    const received: Received = { creations: [], batches: [] };
    const wrapper = await mountForm(groupServer(received));

    await screen().get('input[name="title"]').setValue(" Lisbon ");
    await pickIcon("portugal", "🇵🇹", "flag: Portugal");
    await addParticipants(["Ben", "Chloé"]);
    await submit();

    await vi.waitFor(() => {
      expect(received.creations).toHaveLength(1);
    });
    const [creation] = received.creations;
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

  describe("when a press takes the focus away from a name already taken", () => {
    const taken = enUS.groupForm.errors.nameTaken.replace("{name}", "ana");

    test("shows the error once the click is over, for the button not to move under the pointer", async () => {
      await leaveTakenNameByPress();
      expect(screen().text()).not.toContain(taken);

      await screen().get('[data-test="add-participant"]').trigger("click");

      await vi.waitFor(() => {
        expect(screen().text()).toContain(taken);
      });
      expect(screen().findAll('[data-test="participant"]')).toHaveLength(3);
    });

    test("shows the error once the press is released beside the button, without a click", async () => {
      await leaveTakenNameByPress();
      expect(screen().text()).not.toContain(taken);

      await screen().trigger("pointerup");

      await vi.waitFor(() => {
        expect(screen().text()).toContain(taken);
      });
    });
  });

  test("shows the errors of the form and sends nothing", async () => {
    const received: Received = { creations: [], batches: [] };
    await mountForm(groupServer(received));

    await addParticipants(["Ben", "ANA", "ben"]);
    await submit();

    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.groupForm.errors.required);
    });
    expect(screen().text()).toContain(enUS.groupForm.errors.nameTaken.replace("{name}", "ANA"));
    expect(screen().text()).toContain(enUS.groupForm.errors.nameTaken.replace("{name}", "ben"));
    expect(received.creations).toEqual([]);
  });

  test("opens over the page it is asked from, which a cancellation shows again", async () => {
    server.use(...shellHandlers());
    setWindowWidth(WIDTHS.large);
    const { wrapper, router } = await mountShellAt(`/groups/${ITALY.id}/expenses`);
    await untilGroupShown(wrapper);

    await router.push("/groups/new");
    await flushPromises();
    expect(wrapper.get("main").text()).toContain(ITALY.title);

    await screen().get('[data-test="cancel-creation"]').trigger("click");
    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toBe(`/groups/${ITALY.id}/expenses`);
    });
  });

  test("replaces the form with the new group, so going back shows the page under the form", async () => {
    const received: Received = { creations: [], batches: [] };
    server.use(...groupServer(received), ...shellHandlers());
    setWindowWidth(WIDTHS.large);
    const { wrapper, router } = await mountShellAt("/");
    await router.push("/groups/new");
    await flushPromises();

    await screen().get('input[name="title"]').setValue("Lisbon");
    await submit();
    await vi.waitFor(() => {
      expect(received.creations).toHaveLength(1);
    });
    await untilGroupOpens(wrapper, received.creations[0]?.id ?? "");

    router.back();
    await vi.waitFor(() => {
      expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.home);
    });
  });

  test("lets the only participant be renamed once it is not alone", async () => {
    await mountForm(groupServer({ creations: [], batches: [] }));
    const own = screen().get('input[name="participants.0.name"]');

    expect(own.attributes("readonly")).toBeDefined();
    await addParticipants(["Ben"]);
    expect(own.attributes("readonly")).toBeUndefined();
  });

  test("renames the creator's participant before it creates another one under the name it leaves", async () => {
    const received: Received = { creations: [], batches: [] };
    const wrapper = await mountForm(groupServer(received));

    await screen().get('input[name="title"]').setValue("Lisbon");
    await addParticipants(["Ana"]);
    await screen().get('input[name="participants.0.name"]').setValue("Bob");
    await submit();

    await vi.waitFor(() => {
      expect(received.creations).toHaveLength(1);
    });
    await untilGroupOpens(wrapper, received.creations[0]?.id ?? "");
    await untilParticipantsSent(received, 2);
    expect(sentParticipants(received)).toEqual([
      { id: ANA.id, name: "Bob" },
      { id: expect.stringMatching(UUID_V7), name: "Ana" },
    ]);
  });

  test("gives the name of the participant marked as me to the creator's, and creates the others", async () => {
    const received: Received = { creations: [], batches: [] };
    const wrapper = await mountForm(groupServer(received));

    await screen().get('input[name="title"]').setValue("Lisbon");
    await addParticipants(["Ben"]);
    await screen().get('[data-test="select-me"]').trigger("click");
    await submit();

    await vi.waitFor(() => {
      expect(received.creations).toHaveLength(1);
    });
    await untilGroupOpens(wrapper, received.creations[0]?.id ?? "");
    await untilParticipantsSent(received, 2);
    expect(sentParticipants(received)).toEqual([
      { id: ANA.id, name: "Ben" },
      { id: expect.stringMatching(UUID_V7), name: "Ana" },
    ]);
  });

  test("removes any participant but the one marked as me, and says why it cannot", async () => {
    const wrapper = await mountForm(groupServer({ creations: [], batches: [] }));
    const tooltips = (): unknown[] => wrapper.findAllComponents(TooltipButton).map((button) => button.props("tooltip"));

    expect(tooltips()).toContain(enUS.groupForm.removeMe);
    await addParticipants(["Ben", "Chloe"]);

    await removeButton(0)?.trigger("click");
    expect(screen().findAll('[data-test="participant"]')).toHaveLength(3);
    await vi.waitFor(() => {
      expect(screen().get('[role="tooltip"]').text()).toContain(enUS.groupForm.removeMe);
    });

    await screen().get('[data-test="select-me"]').trigger("click");
    expect(removeButton(0)?.attributes("aria-disabled")).toBe("false");
    expect(removeButton(1)?.attributes("aria-disabled")).toBe("true");

    await removeButton(0)?.trigger("click");

    const names = screen()
      .findAll<HTMLInputElement>('[data-test="participant"] input')
      .map((input) => input.element.value);
    expect(names).toEqual(["Ben", "Chloe"]);
  });

  test("creates a group whose creator is none of its participants, once the badge that marks them is clicked", async () => {
    const received: Received = { creations: [], batches: [] };
    const wrapper = await mountForm(groupServer(received));
    await screen().get('input[name="title"]').setValue("Lisbon");
    await addParticipants(["Ben"]);

    await screen().get('[data-test="me"]').trigger("click");
    expect(screen().find('[data-test="me"]').exists()).toBe(false);
    await screen().get('[data-test="remove-participant"]').trigger("click");
    await submit();

    await vi.waitFor(() => {
      expect(received.creations).toMatchObject([{ withoutParticipant: true }]);
    });
    await untilGroupOpens(wrapper, received.creations[0]?.id ?? "");
    await untilParticipantsSent(received, 1);
    expect(sentParticipants(received)).toEqual([{ id: expect.stringMatching(UUID_V7), name: "Ben" }]);
  });

  test("unlinks the creator and deletes their participant when a retry says that they are none of them", async () => {
    const received: Received = { creations: [], batches: [], links: [] };
    const wrapper = await mountForm(groupServer(received, { response: true }));
    await screen().get('input[name="title"]').setValue("Lisbon");
    await submit();
    await untilAlertShows();

    await screen().get('[data-test="me"]').trigger("click");
    await submit();

    await untilGroupOpens(wrapper, received.creations[0]?.id ?? "");
    await untilParticipantsSent(received, 1);
    expect(received.links).toEqual([null]);
    expect(received.batches.flat()).toMatchObject([
      { type: "participant.delete", entityId: ANA.id },
      { type: "participant.upsert", name: "Ana" },
    ]);
  });

  test("links the creator to the participant that a retry says they are, once the server has it", async () => {
    const received: Received = { creations: [], batches: [], links: [] };
    const wrapper = await mountForm(groupServer(received, { response: true }));
    await screen().get('input[name="title"]').setValue("Lisbon");
    await screen().get('[data-test="me"]').trigger("click");
    await submit();
    await untilAlertShows();

    await screen().get('[data-test="select-me"]').trigger("click");
    await submit();

    await untilGroupOpens(wrapper, received.creations[0]?.id ?? "");
    expect(sentParticipants(received)).toEqual([{ id: expect.stringMatching(UUID_V7), name: "Ana" }]);
    expect(received.links).toEqual([sentParticipants(received)[0]?.id]);
  });

  describe("after the answer that linked the creator to a participant of the form was lost", () => {
    test("keeps that participant when the creator is none of them in the end", async () => {
      const received: Received = { creations: [], batches: [], links: [] };
      const wrapper = await loseLink(received);

      await screen().get('[data-test="me"]').trigger("click");
      await submit();

      await untilGroupOpens(wrapper, received.creations[0]?.id ?? "");
      await untilParticipantsSent(received, 2);
      const [ana] = sentParticipants(received);
      expect(received.links).toEqual([ana?.id, null]);
      expect(received.batches.flat()).toMatchObject([
        { type: "participant.upsert", name: "Ana" },
        { type: "participant.upsert", name: "Ben" },
      ]);
    });

    test("keeps the name of that participant when the creator is another one in the end", async () => {
      const received: Received = { creations: [], batches: [], links: [] };
      const wrapper = await loseLink(received);

      await screen().get('[data-test="select-me"]').trigger("click");
      await submit();

      await untilGroupOpens(wrapper, received.creations[0]?.id ?? "");
      const [ana, ben, ...others] = sentParticipants(received);
      expect([ana?.name, ben?.name, others]).toEqual(["Ana", "Ben", []]);
      expect(ben?.id).not.toBe(ana?.id);
      expect(received.links).toEqual([ana?.id, ben?.id]);
    });
  });

  test("does not write again the participant of the creator that an earlier attempt deleted", async () => {
    const received: Received = { creations: [], batches: [], links: [] };
    const wrapper = await mountForm(groupServer(received, { response: true, snapshot: true, link: true }));
    await screen().get('input[name="title"]').setValue("Lisbon");
    await submit();
    await untilAlertShows();
    await screen().get('[data-test="me"]').trigger("click");
    await submit();
    await vi.waitFor(() => {
      expect(received.links).toEqual([null]);
    });
    await untilAlertShows();
    await screen().get('[data-test="select-me"]').trigger("click");
    await submit();
    await vi.waitFor(() => {
      expect(received.links).toHaveLength(2);
    });
    await untilAlertShows();

    await addParticipants(["Ben"]);
    await submit();

    await untilGroupOpens(wrapper, received.creations[0]?.id ?? "");
    await untilParticipantsSent(received, 2);
    expect(received.batches.flat()).toMatchObject([
      { type: "participant.delete", entityId: ANA.id },
      { type: "participant.upsert", name: "Ana" },
      { type: "participant.upsert", name: "Ben" },
    ]);
  });

  test("sends a retried submission under the same identifier, which creates a single group", async () => {
    const received: Received = { creations: [], batches: [] };
    const wrapper = await mountForm(groupServer(received, { creation: true }));
    await screen().get('input[name="title"]').setValue("Lisbon");
    await addParticipants(["Ben"]);

    await submit();
    await untilAlertShows();
    expect(wrapper.vm.$router.currentRoute.value.name).toBe(ROUTE_NAMES.createGroup);

    await submit();

    await vi.waitFor(() => {
      expect(received.creations).toHaveLength(2);
    });
    const [first, second] = received.creations;
    expect(second).toEqual(first);
    await untilGroupOpens(wrapper, first?.id ?? "");
    await untilParticipantsSent(received, 1);
  });

  test("sends the settings changed between a creation whose answer was lost and its retry", async () => {
    const received: Received = { creations: [], batches: [] };
    const wrapper = await mountForm(groupServer(received, { response: true }));
    await screen().get('input[name="title"]').setValue("Lisbon");

    await submit();
    await untilAlertShows();
    await screen().get('input[name="title"]').setValue("Porto");
    await screen().get("textarea").setValue("In June");
    await submit();

    await untilGroupOpens(wrapper, received.creations[0]?.id ?? "");
    await vi.waitFor(() => {
      expect(received.batches.flat()).toContainEqual(
        expect.objectContaining({ type: "group.update", title: "Porto", description: "In June" }),
      );
    });
  });

  test("keeps the identifier of a creation whose answer was lost when the form is closed and opened again", async () => {
    const received: Received = { creations: [], batches: [] };
    const wrapper = await mountForm(groupServer(received, { response: true }));
    const router = wrapper.vm.$router;
    await screen().get('input[name="title"]').setValue("Lisbon");

    await submit();
    await untilAlertShows();
    await screen().get('[data-test="cancel-creation"]').trigger("click");
    await vi.waitFor(() => {
      expect(screen().find('input[name="title"]').exists()).toBe(false);
    });
    await router.push("/groups/new");
    await vi.waitFor(() => {
      expect(screen().get<HTMLInputElement>('input[name="participants.0.name"]').element.value).toBe("Ana");
    });
    await screen().get('input[name="title"]').setValue("Lisbon");
    await submit();

    await vi.waitFor(() => {
      expect(received.creations).toHaveLength(2);
    });
    expect(received.creations[1]?.id).toBe(received.creations[0]?.id);
  });

  test("does not open the group of a creation whose form was closed before the answer", async () => {
    const received: Received = { creations: [], batches: [] };
    const answer = Promise.withResolvers<undefined>();
    const held = http.post(`${API_URL}/groups`, async () => {
      await answer.promise;

      return undefined;
    });
    const wrapper = await mountForm([held, ...groupServer(received)]);
    const router = wrapper.vm.$router;
    await screen().get('input[name="title"]').setValue("Lisbon");

    await submit();
    await screen().get('[data-test="cancel-creation"]').trigger("click");
    await vi.waitFor(() => {
      expect(screen().find('input[name="title"]').exists()).toBe(false);
    });
    await router.push("/groups/new");
    await vi.waitFor(() => {
      expect(screen().get('[data-test="create-group"]').attributes("disabled")).toBeDefined();
    });
    answer.resolve(undefined);

    /* The button of the new form is loading until the creation ends, the opening of its group included. */
    await vi.waitFor(() => {
      expect(received.creations).toHaveLength(1);
      expect(screen().get('[data-test="create-group"]').attributes("disabled")).toBeUndefined();
    });
    expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.createGroup);
  });

  test("lets a name be typed in full in an empty row that is left alone", async () => {
    await mountForm(groupServer({ creations: [], batches: [] }));

    await screen().get('[data-test="add-participant"]').trigger("click");
    await screen().get('[data-test="select-me"]').trigger("click");
    await screen().get('[data-test="remove-participant"]').trigger("click");
    const own = screen().get('input[name="participants.0.name"]');
    await own.setValue("A");

    expect(own.attributes("readonly")).toBeUndefined();
  });

  test("leaves the name of the only participant editable once it was changed while they were not me", async () => {
    await mountForm(groupServer({ creations: [], batches: [] }));
    const own = screen().get('input[name="participants.0.name"]');

    await screen().get('[data-test="me"]').trigger("click");
    await own.setValue("");
    await screen().get('[data-test="select-me"]').trigger("click");

    expect(own.attributes("readonly")).toBeUndefined();
  });

  test("does not leave the error of a removed participant under another one", async () => {
    await mountForm(groupServer({ creations: [], batches: [] }));
    const taken = enUS.groupForm.errors.nameTaken.replace("{name}", "Ben");

    await addParticipants(["Ben", "Ben", "Chloé"]);
    await submit();
    await vi.waitFor(() => {
      expect(screen().text()).toContain(taken);
    });
    await screen().findAll('[data-test="remove-participant"]')[1]?.trigger("click");

    await vi.waitFor(() => {
      expect(screen().text()).not.toContain(taken);
    });
  });

  test("writes the participants once when a retry follows a failure after the group was created", async () => {
    const received: Received = { creations: [], batches: [] };
    const wrapper = await mountForm(groupServer(received, { snapshot: true }));
    await screen().get('input[name="title"]').setValue("Lisbon");
    await addParticipants(["Ben", "Chloe"]);

    await submit();
    await untilAlertShows();
    await submit();

    await untilGroupOpens(wrapper, received.creations[0]?.id ?? "");
    await untilParticipantsSent(received, 2);
    expect(new Set(sentParticipants(received).map(({ id }) => id)).size).toBe(2);
  });
});

/** Has the page follow the account that signed in in another tab. */
async function followBen(wrapper: VueWrapper, database: LocalDatabase): Promise<void> {
  server.use(http.get(`${API_URL}/users/me`, () => HttpResponse.json({ ...PROFILE, id: BEN_USER })));
  useApiErrorStore(wrapper.vm.$pinia).report(new AccountChangedError());
  await vi.waitFor(() => {
    expect(database.accountId).toBe(BEN_USER);
  });
}

/** Refuses the change of the participant of the creator, and gives the account that each request names. */
function refuseLinks(method: "put" | "delete"): (string | null)[] {
  const named: (string | null)[] = [];
  server.use(
    http[method](`${API_URL}/groups/:groupId/members/me/participant`, ({ request }) => {
      named.push(request.headers.get(ACCOUNT_HEADER));

      return errorResponse(412, "account_mismatch");
    }),
  );

  return named;
}

describe("a page that goes to another account while it creates a group", () => {
  test("reports no failure to the new account, which cannot read the group", async () => {
    const database = emptyLocalDatabase();
    const received: Received = { creations: [], batches: [] };
    const wrapper = await mountForm(groupServer(received), database);
    server.use(
      http.post(`${API_URL}/groups`, async () => {
        await followBen(wrapper, database);

        return undefined;
      }),
      http.get(`${API_URL}/groups/:groupId/snapshot`, () => errorResponse(404, "not_found")),
    );
    await screen().get('input[name="title"]').setValue("Lisbon");

    await submit();

    await vi.waitFor(() => {
      expect(received.creations).toHaveLength(1);
      expect(database.accountId).toBe(BEN_USER);
      const creations = useMutationCache(wrapper.vm.$pinia).getEntries();
      expect(creations.map(({ asyncStatus }) => asyncStatus.value)).toEqual(["idle"]);
    });
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  });

  test("unlinks the creator from their participant in the name of the previous account", async () => {
    const database = emptyLocalDatabase();
    const wrapper = await mountForm(groupServer({ creations: [], batches: [] }, { response: true }), database);
    await screen().get('input[name="title"]').setValue("Lisbon");
    await submit();
    await untilAlertShows();
    const named = refuseLinks("delete");
    server.use(
      http.post(`${API_URL}/groups`, async () => {
        await followBen(wrapper, database);

        return undefined;
      }),
    );
    await screen().get('[data-test="me"]').trigger("click");

    await submit();

    await vi.waitFor(() => {
      expect(named).toEqual([ANA_USER]);
    });
  });

  test("links the creator to their participant in the name of the previous account", async () => {
    const database = emptyLocalDatabase();
    const wrapper = await mountForm(groupServer({ creations: [], batches: [] }, { response: true }), database);
    await screen().get('input[name="title"]').setValue("Lisbon");
    await screen().get('[data-test="me"]').trigger("click");
    await submit();
    await untilAlertShows();
    const named = refuseLinks("put");
    server.use(
      http.post(`${API_URL}/groups/:groupId/mutations`, async () => {
        await followBen(wrapper, database);

        return undefined;
      }),
    );
    await screen().get('[data-test="select-me"]').trigger("click");

    await submit();

    await vi.waitFor(() => {
      expect(named).toEqual([ANA_USER]);
    });
  });
});
