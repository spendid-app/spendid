import { useMutationCache } from "@pinia/colada";
import { schemas, type Group, type GroupCreate, type Participant } from "@spendid/client";
import { flushPromises, type DOMWrapper, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse, type HttpHandler } from "msw";
import { describe, expect, test, vi } from "vitest";
import TooltipButton from "../../components/TooltipButton.vue";
import enUS from "../../locales/en-US.json";
import { ROUTE_NAMES } from "../../router/names";
import { useApiErrorStore } from "../../stores/apiErrors";
import { AccountChangedError } from "../../api/accountChange";
import type { LocalDatabase } from "../../sync/database";
import { API_URL, errorResponse, useMockedApi } from "../support/api";
import { BEN_USER } from "../support/expenses";
import { emptyLocalDatabase } from "../support/localDatabase";
import { losePage } from "../support/lostPages";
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
import { changesPage, snapshotPage } from "../support/sync";
import { screen, submit } from "../support/screen";
import { toastElements, toastTexts, untilOnlyToastIs } from "../support/toasts";

const server = useMockedApi();
useCleanBrowser();

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

/** How the mocked server fails, the first time only. */
interface FirstFailure {
  /** The group is not created, or it is but the answer says that it failed, as when the response is lost. */
  readonly failure?: "creation" | "response";
}

function groupOf(creation: GroupCreate): Group {
  return {
    ...ITALY,
    id: creation.id,
    title: creation.title,
    icon: creation.icon ?? null,
    description: creation.description ?? null,
    currencyCode: creation.currencyCode,
    participantId: creation.participantId ?? null,
  };
}

function participantsOf(creation: GroupCreate): Participant[] {
  return creation.participants.map(({ id, name }) => ({
    id,
    name,
    archived: false,
    linked: id === creation.participantId,
    rev: 1,
  }));
}

/**
 * Answers the creation of groups and the synchronization of each, as the server does.
 *
 * It takes no other write: a creation that sent one would fail its test.
 *
 * @param received - Takes the body of each request that creates a group, in order.
 */
function groupServer(received: GroupCreate[], { failure }: FirstFailure = {}): HttpHandler[] {
  const created = new Map<string, GroupCreate>();

  return [
    http.post(`${API_URL}/groups`, async ({ request }) => {
      const creation = schemas.zGroupCreate.parse(await request.json());
      const fails = failure !== undefined && received.length === 0;
      received.push(creation);

      if (!(fails && failure === "creation") && !created.has(creation.id)) {
        created.set(creation.id, creation);
      }

      return fails
        ? errorResponse(500, "internal_error")
        : HttpResponse.json(groupOf(created.get(creation.id) ?? creation), { status: 201 });
    }),
    http.get(`${API_URL}/groups/:groupId/snapshot`, ({ params }) => {
      const creation = created.get(String(params["groupId"]));

      return creation === undefined
        ? undefined
        : HttpResponse.json(snapshotPage(groupOf(creation), 1, { participants: participantsOf(creation) }));
    }),
    http.get(`${API_URL}/groups/:groupId/changes`, ({ params }) =>
      created.has(String(params["groupId"])) ? HttpResponse.json(changesPage(1, [])) : undefined,
    ),
  ];
}

async function mountForm(handlers: HttpHandler[], database?: LocalDatabase): Promise<VueWrapper> {
  setWindowWidth(WIDTHS.large);
  server.use(...handlers, ...shellHandlers());
  const { wrapper } = await mountShellAt("/groups/new", undefined, database);
  await vi.waitFor(() => {
    expect(screen().get<HTMLInputElement>('input[name="participants.0.name"]').element.value).toBe("Ana");
    /* The form takes the focus a moment after it shows: later, it would close what a test opened too soon. */
    expect(document.activeElement).toBe(screen().get('input[name="title"]').element);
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
async function untilFailureShows(): Promise<void> {
  await vi.waitFor(() => {
    expect(toastElements()).toHaveLength(1);
    expect(screen().get('[data-test="create-group"]').attributes("disabled")).toBeUndefined();
  });
}

/** Waits until the mocked server received a number of creations, and gives them. */
async function untilReceived(received: readonly GroupCreate[], count: number): Promise<readonly GroupCreate[]> {
  await vi.waitFor(() => {
    expect(received).toHaveLength(count);
  });

  return received;
}

/**
 * Sends the form of a group without any participant.
 *
 * The identifier of a participant is new in each form: without one, nothing tells two such creations apart.
 */
async function submitGroupOfNobody(): Promise<void> {
  await screen().get('input[name="title"]').setValue("Lisbon");
  await screen().get('[data-test="me"]').trigger("click");
  await screen().get('[data-test="remove-participant"]').trigger("click");
  await submit();
}

/** Types a name already taken, then presses the button that adds a participant, without a click yet. */
async function leaveTakenNameByPress(): Promise<void> {
  await mountForm(groupServer([]));
  await addParticipants([""]);
  await typeThenPress(
    screen().get<HTMLInputElement>('input[name="participants.1.name"]'),
    "ana",
    screen().get('[data-test="add-participant"]'),
  );
}

describe("creating a group", () => {
  test("creates the group with its participants in one request, under identifiers of the client, and opens it", async () => {
    const received: GroupCreate[] = [];
    const wrapper = await mountForm(groupServer(received));

    await screen().get('input[name="title"]').setValue(" Lisbon ");
    await pickIcon("portugal", "🇵🇹", "flag: Portugal");
    await addParticipants(["Ben", " Chloé "]);
    await submit();

    const [creation] = await untilReceived(received, 1);
    expect(creation).toEqual({
      id: expect.stringMatching(UUID_V7),
      title: "Lisbon",
      icon: "🇵🇹",
      description: null,
      currencyCode: "EUR",
      participants: ["Ana", "Ben", "Chloé"].map((name) => ({ id: expect.stringMatching(UUID_V7), name })),
      participantId: creation?.participants[0]?.id,
    });
    await untilGroupOpens(wrapper, creation?.id ?? "");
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

  test("shows no error as the title, which the form focused by itself, is left before typing", async () => {
    await mountForm(groupServer([]));

    screen().get<HTMLInputElement>('input[name="title"]').element.blur();
    await flushPromises();

    expect(screen().text()).not.toContain(enUS.groupForm.errors.required);
  });

  test("shows the errors of the form and sends nothing", async () => {
    const received: GroupCreate[] = [];
    await mountForm(groupServer(received));

    await addParticipants(["Ben", "ANA", "ben"]);
    await submit();

    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.groupForm.errors.required);
    });
    expect(screen().text()).toContain(enUS.groupForm.errors.nameTaken.replace("{name}", "ANA"));
    expect(screen().text()).toContain(enUS.groupForm.errors.nameTaken.replace("{name}", "ben"));
    expect(received).toEqual([]);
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
    const received: GroupCreate[] = [];
    server.use(...groupServer(received), ...shellHandlers());
    setWindowWidth(WIDTHS.large);
    const { wrapper, router } = await mountShellAt("/");
    await router.push("/groups/new");
    await flushPromises();

    await screen().get('input[name="title"]').setValue("Lisbon");
    await submit();
    await vi.waitFor(() => {
      expect(received).toHaveLength(1);
    });
    await untilGroupOpens(wrapper, received[0]?.id ?? "");

    router.back();
    await vi.waitFor(() => {
      expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.home);
    });
  });

  test("lets the only participant be renamed once it is not alone", async () => {
    await mountForm(groupServer([]));
    const own = screen().get('input[name="participants.0.name"]');

    expect(own.attributes("readonly")).toBeDefined();
    await addParticipants(["Ben"]);
    expect(own.attributes("readonly")).toBeUndefined();
  });

  test("says which participant the creator is when they choose another one", async () => {
    const received: GroupCreate[] = [];
    await mountForm(groupServer(received));

    await screen().get('input[name="title"]').setValue("Lisbon");
    await addParticipants(["Ben"]);
    await screen().get('[data-test="select-me"]').trigger("click");
    await submit();

    const [creation] = await untilReceived(received, 1);
    expect(creation?.participants.find(({ id }) => id === creation.participantId)?.name).toBe("Ben");
  });

  test("removes any participant but the one marked as me, and says why it cannot", async () => {
    const wrapper = await mountForm(groupServer([]));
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
    const received: GroupCreate[] = [];
    const wrapper = await mountForm(groupServer(received));
    await screen().get('input[name="title"]').setValue("Lisbon");
    await addParticipants(["Ben"]);

    await screen().get('[data-test="me"]').trigger("click");
    expect(screen().find('[data-test="me"]').exists()).toBe(false);
    await screen().get('[data-test="remove-participant"]').trigger("click");
    await submit();

    const [creation] = await untilReceived(received, 1);
    expect(creation).toMatchObject({ participants: [{ name: "Ben" }], withoutParticipant: true });
    expect(creation).not.toHaveProperty("participantId");
    await untilGroupOpens(wrapper, creation?.id ?? "");
  });

  test.each(["creation", "response"] as const)(
    "sends the same creation again after a failure of the %s, which creates a single group",
    async (failure) => {
      const received: GroupCreate[] = [];
      const wrapper = await mountForm(groupServer(received, { failure }));
      await screen().get('input[name="title"]').setValue("Lisbon");
      await addParticipants(["Ben"]);

      await submit();
      await untilFailureShows();
      expect(wrapper.vm.$router.currentRoute.value.name).toBe(ROUTE_NAMES.createGroup);
      await submit();

      const [first, second] = await untilReceived(received, 2);
      expect(second).toEqual(first);
      await untilGroupOpens(wrapper, first?.id ?? "");
    },
  );

  test("creates a single group when its page cannot be loaded, which is no failure of the creation", async () => {
    const received: GroupCreate[] = [];
    const wrapper = await mountForm(groupServer(received));
    losePage(server, wrapper.vm.$router, ROUTE_NAMES.groupExpenses);
    await submitGroupOfNobody();
    await untilOnlyToastIs(enUS.errors.unreachable);
    await vi.waitFor(() => {
      expect(screen().get('[data-test="create-group"]').attributes("disabled")).toBeUndefined();
    });

    await submit();

    const [first, second] = await untilReceived(received, 2);
    expect(second).toEqual(first);
    await untilOnlyToastIs(enUS.errors.unreachable);
  });

  test("creates another group, with the values sent last, when they changed after a failure", async () => {
    const received: GroupCreate[] = [];
    const wrapper = await mountForm(groupServer(received, { failure: "response" }));
    await screen().get('input[name="title"]').setValue("Lisbon");

    await submit();
    await untilFailureShows();
    await addParticipants(["Ben"]);
    await submit();

    const [first, second] = await untilReceived(received, 2);
    expect(second?.id).not.toBe(first?.id);
    expect(second?.participants.map(({ name }) => name)).toEqual(["Ana", "Ben"]);
    await untilGroupOpens(wrapper, second?.id ?? "");
  });

  test("creates a second group from the same values once the first one succeeded", async () => {
    const received: GroupCreate[] = [];
    const wrapper = await mountForm(groupServer(received));

    await submitGroupOfNobody();
    const [first] = await untilReceived(received, 1);
    await untilGroupOpens(wrapper, first?.id ?? "");
    await wrapper.vm.$router.push("/groups/new");
    await vi.waitFor(() => {
      expect(screen().find('[data-test="me"]').exists()).toBe(true);
      expect(screen().get('[data-test="create-group"]').attributes("disabled")).toBeUndefined();
    });
    await submitGroupOfNobody();

    const [, second] = await untilReceived(received, 2);
    expect(second?.id).not.toBe(first?.id);
    await untilGroupOpens(wrapper, second?.id ?? "");
  });

  test("does not open the group of a creation whose form was closed before the answer", async () => {
    const received: GroupCreate[] = [];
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
      expect(received).toHaveLength(1);
      expect(screen().get('[data-test="create-group"]').attributes("disabled")).toBeUndefined();
    });
    expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.createGroup);
  });

  test("lets a name be typed in full in an empty row that is left alone", async () => {
    await mountForm(groupServer([]));

    await screen().get('[data-test="add-participant"]').trigger("click");
    await screen().get('[data-test="select-me"]').trigger("click");
    await screen().get('[data-test="remove-participant"]').trigger("click");
    const own = screen().get('input[name="participants.0.name"]');
    await own.setValue("A");

    expect(own.attributes("readonly")).toBeUndefined();
  });

  test("leaves the name of the only participant editable once it was changed while they were not me", async () => {
    await mountForm(groupServer([]));
    const own = screen().get('input[name="participants.0.name"]');

    await screen().get('[data-test="me"]').trigger("click");
    await own.setValue("");
    await screen().get('[data-test="select-me"]').trigger("click");

    expect(own.attributes("readonly")).toBeUndefined();
  });

  test("does not leave the error of a removed participant under another one", async () => {
    await mountForm(groupServer([]));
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
});

/** Has the page follow the account that signed in in another tab. */
async function followBen(wrapper: VueWrapper, database: LocalDatabase): Promise<void> {
  server.use(http.get(`${API_URL}/users/me`, () => HttpResponse.json({ ...PROFILE, id: BEN_USER })));
  useApiErrorStore(wrapper.vm.$pinia).report(new AccountChangedError());
  await vi.waitFor(() => {
    expect(database.accountId).toBe(BEN_USER);
  });
}

describe("a page that goes to another account while it creates a group", () => {
  test("reports no failure to the new account, which cannot read the group", async () => {
    const database = emptyLocalDatabase();
    const received: GroupCreate[] = [];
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
      expect(received).toHaveLength(1);
      expect(database.accountId).toBe(BEN_USER);
      const creations = useMutationCache(wrapper.vm.$pinia).getEntries();
      expect(creations.map(({ asyncStatus }) => asyncStatus.value)).toEqual(["idle"]);
    });
    expect(toastTexts()).toEqual([]);
  });
});
