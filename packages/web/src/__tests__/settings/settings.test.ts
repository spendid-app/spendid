import type { Category, Change, Expense, Group, Membership, Mutation, MutationResult } from "@spendid/client";
import { DOMWrapper, flushPromises, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import type { Router } from "vue-router";
import { DEFAULT_CATEGORY_ICON } from "../../config/groups";
import enUS from "../../locales/en-US.json";
import type { LocalDatabase } from "../../sync/database";
import { readGroupView } from "../../sync/projection";
import { synchronizeGroup } from "../../sync/synchronize";
import { writeChange } from "../../sync/write";
import { API_URL, errorResponse, serverInfo, useMockedApi } from "../support/api";
import {
  ANA,
  ANA_USER,
  ANA_WITHOUT_PARTICIPANT,
  BEN,
  BEN_USER,
  CHLOE_USER,
  expenseOf,
  RESTAURANT,
  tripEntities,
  tripIn,
} from "../support/expenses";
import { emptyLocalDatabase } from "../support/localDatabase";
import {
  listItem,
  mountShellAt,
  SEVERAL_REQUESTS_WAIT,
  setWindowWidth,
  shellHandlers,
  untilGroupShown,
  useCleanBrowser,
  WIDTHS,
} from "../support/shell";
import { applied, batchOf, changesPage, entryIdOf, rejected, snapshotPage } from "../support/sync";

const server = useMockedApi();
useCleanBrowser();

const OWNED = tripIn("EUR");
const MEMBER_VIEW: Group = { ...OWNED, userId: BEN_USER, role: "member", participantId: BEN.id };
const GROUP_URL = `${API_URL}/groups/${OWNED.id}`;
const SETTINGS_PATH = `/groups/${OWNED.id}/settings`;
const TEXTS = enUS.settings;
const MEMBERSHIPS = tripEntities([]).memberships ?? [];
const OWNER_ALONE = MEMBERSHIPS.filter(({ role }) => role === "owner");

/** What the group of a test holds, besides its participants. */
interface TripContent {
  group?: Group;
  expenses?: Expense[];
  memberships?: Membership[];
  categories?: Category[];
}

/** A local copy that holds the group. */
async function databaseWith(content: TripContent = {}): Promise<LocalDatabase> {
  const { group = OWNED, expenses = [], memberships = MEMBERSHIPS, categories = [RESTAURANT] } = content;
  const database = emptyLocalDatabase();
  server.use(
    http.get(`${GROUP_URL}/snapshot`, () =>
      HttpResponse.json(snapshotPage(group, 1, { ...tripEntities(expenses), memberships, categories })),
    ),
    http.get(`${GROUP_URL}/changes`, () => HttpResponse.json(changesPage(1))),
    http.get(`${API_URL}/groups`, () => HttpResponse.json({ items: [listItem(group, "0")], nextCursor: null })),
    ...shellHandlers(),
  );
  await synchronizeGroup({ database, groupId: group.id, report: () => undefined });

  return database;
}

/** Answers each mutation, and keeps them. */
function serveMutations(
  answer: (mutation: Mutation) => MutationResult = ({ mutationId }) => applied(mutationId, 2, 2),
): Mutation[] {
  const sent: Mutation[] = [];
  server.use(
    http.post(`${GROUP_URL}/mutations`, async ({ request }) => {
      const batch = await batchOf(request);
      sent.push(...batch);

      return HttpResponse.json({ results: batch.map(answer) });
    }),
  );

  return sent;
}

/** The whole document: dialogs are drawn outside of the mounted application. */
function screen(): DOMWrapper<HTMLElement> {
  return new DOMWrapper(document.body);
}

/** The settings opened on a page. */
interface OpenedSettings {
  wrapper: VueWrapper;
  router: Router;
}

async function openSettings(database: LocalDatabase, width: number = WIDTHS.phone): Promise<OpenedSettings> {
  setWindowWidth(width);
  const mounted = await mountShellAt(SETTINGS_PATH, undefined, database);
  await untilGroupShown(mounted.wrapper);
  await vi.waitFor(() => {
    expect(screen().find('[data-test="group-settings"]').exists()).toBe(true);
  });

  return mounted;
}

/** What a test reads from a select, and how it picks a value in it. */
interface SelectHandle {
  prop: (name: string) => unknown;
  choose: (value: string) => void;
}

/** The select of a form, whose list is drawn elsewhere in the document. */
function selectOf(wrapper: VueWrapper, name: string): SelectHandle {
  const select = wrapper.findAllComponents({ name: "SelectMenu" }).find((each) => each.vm.$attrs["data-test"] === name);

  if (select === undefined) {
    throw new Error(`No select is named "${name}".`);
  }

  return {
    prop: (prop) => select.props(prop),
    choose: (value) => {
      select.vm.$emit("update:modelValue", value);
    },
  };
}

async function saveSettings(): Promise<void> {
  await screen().get('[data-test="group-settings"]').trigger("submit");
  await flushPromises();
}

async function addCategory(name: string): Promise<void> {
  const form = screen().get('[data-test="add-category"]');
  await form.get('[data-test="category-name"]').setValue(name);
  await form.trigger("submit");
  await flushPromises();
}

async function press(name: string): Promise<void> {
  await screen().get(`[data-test="${name}"]`).trigger("click");
  await flushPromises();
}

async function confirmDialog(): Promise<void> {
  const button = await vi.waitFor(() => screen().get('[data-test="confirm"]'));
  await button.trigger("click");
  await flushPromises();
}

async function typeTitle(title: string): Promise<void> {
  const field = await vi.waitFor(() => screen().get('[data-test="typed-title"]'));
  await field.setValue(title);
  await screen().get('[data-test="delete-form"]').trigger("submit");
  await flushPromises();
}

async function categoriesIn(database: LocalDatabase): Promise<string[]> {
  return (await readGroupView(database, OWNED.id))?.categories.map(({ name }) => name) ?? [];
}

/** Answers that the group is gone, and counts the requests to a path that make it so. */
function serveDeparture(method: "post" | "delete", url: string): { count: number } {
  const requests = { count: 0 };
  server.use(
    http[method](url, () => {
      requests.count += 1;
      server.use(http.get(`${GROUP_URL}/changes`, () => errorResponse(410, "group_deleted")));

      return new HttpResponse(null, { status: 204 });
    }),
  );

  return requests;
}

describe("settings of a group", () => {
  test.each([
    ["a narrow window, in its page", WIDTHS.phone],
    ["a large window, in the panel", WIDTHS.large],
  ])("change through the outbox on %s, sending only what changed", async (_case, width) => {
    const database = await databaseWith();
    const sent = serveMutations();
    await openSettings(database, width);

    await screen().get('[data-test="group-settings"] textarea').setValue("  Two weeks  ");
    await saveSettings();

    expect((await readGroupView(database, OWNED.id))?.group.description).toBe("Two weeks");
    await vi.waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]).toEqual({
      type: "group.update",
      mutationId: expect.any(String),
      baseRev: 1,
      description: "Two weeks",
    });
  });

  test("show their new title in the list of groups", async () => {
    const database = await databaseWith();
    serveMutations(({ mutationId }) => {
      const renamed = listItem({ ...OWNED, title: "Porto" }, "0");
      server.use(http.get(`${API_URL}/groups`, () => HttpResponse.json({ items: [renamed], nextCursor: null })));

      return applied(mutationId, 2, 2);
    });
    const { wrapper } = await openSettings(database, WIDTHS.large);

    await screen().get('[data-test="group-settings"] input').setValue("Porto");
    await saveSettings();

    await vi.waitFor(() => {
      expect(wrapper.get(`nav[aria-label="${enUS.nav.label}"]`).text()).toContain("Porto");
    });
  });

  test("refuse an empty title, without writing", async () => {
    const database = await databaseWith();
    await openSettings(database);

    await screen().get('[data-test="group-settings"] input').setValue("  ");
    await saveSettings();

    expect(screen().text()).toContain(enUS.groupForm.errors.required);
    expect((await readGroupView(database, OWNED.id))?.group.title).toBe(OWNED.title);
  });

  test("take a change made elsewhere, except in a field being edited", async () => {
    const database = await databaseWith();
    serveMutations();
    await openSettings(database);
    const title = screen().get<HTMLInputElement>('[data-test="group-settings"] input');
    const description = screen().get<HTMLTextAreaElement>('[data-test="group-settings"] textarea');

    await title.setValue("Mine");
    await writeChange(database, OWNED.id, { type: "group.update", title: "Theirs", description: "Theirs" });

    await vi.waitFor(() => {
      expect(description.element.value).toBe("Theirs");
    });
    expect(title.element.value).toBe("Mine");
  });
});

describe("currency of a group", () => {
  test("is locked once the group has an expense", async () => {
    const { wrapper } = await openSettings(await databaseWith({ expenses: [expenseOf(1)] }));

    expect(selectOf(wrapper, "currency").prop("disabled")).toBe(true);
    expect(screen().text()).toContain(TEXTS.currencyLocked);
  });

  test("changes while the group has no expense", async () => {
    const database = await databaseWith();
    const sent = serveMutations();
    const { wrapper } = await openSettings(database);

    expect(selectOf(wrapper, "currency").prop("disabled")).toBe(false);
    selectOf(wrapper, "currency").choose("USD");
    await saveSettings();

    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ type: "group.update", currencyCode: "USD" }]);
    });
  });

  test("refused by the server for expenses since deleted, is put back without losing the title", async () => {
    const database = await databaseWith();
    const sent = serveMutations((mutation) =>
      "currencyCode" in mutation
        ? rejected(mutation.mutationId, "currency_locked")
        : applied(mutation.mutationId, 2, 2),
    );
    const { wrapper } = await openSettings(database);

    await screen().get('[data-test="group-settings"] input').setValue("Porto");
    selectOf(wrapper, "currency").choose("USD");
    await saveSettings();

    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.errors.codes.currencyLocked);
    });
    expect(sent).toMatchObject([{ title: "Porto" }, { currencyCode: "USD", baseRev: 2 }]);
    expect((await readGroupView(database, OWNED.id))?.group.currencyCode).toBe("EUR");
    await vi.waitFor(() => {
      expect(selectOf(wrapper, "currency").prop("modelValue")).toBe("EUR");
    });
  });
});

describe("categories of a group", () => {
  test("adds a category through the outbox, with an icon", async () => {
    const database = await databaseWith();
    const sent = serveMutations();
    await openSettings(database);

    await addCategory("Museums");

    expect(await categoriesIn(database)).toEqual(["Restaurant", "Museums"]);
    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ type: "category.upsert", name: "Museums", icon: DEFAULT_CATEGORY_ICON }]);
    });
  });

  test.each([
    ["a name that another category has, whatever the case", " RESTAURANT ", "RESTAURANT", TEXTS.errors.nameTaken],
    ["an empty name", "  ", "", TEXTS.errors.nameRequired],
  ])("refuses to add %s", async (_case, typed, name, message) => {
    const database = await databaseWith();
    await openSettings(database);

    await addCategory(typed);

    expect(screen().text()).toContain(message.replace("{name}", name));
    expect(await categoriesIn(database)).toEqual(["Restaurant"]);
  });

  test("renames a category, which keeps its icon", async () => {
    const database = await databaseWith();
    const sent = serveMutations();
    await openSettings(database);

    await press("open-category-editor");
    const form = screen().get('[data-test="edit-category"]');
    await form.get('[data-test="category-name"]').setValue("Meals");
    await form.trigger("submit");
    await flushPromises();

    expect(await categoriesIn(database)).toEqual(["Meals"]);
    expect(screen().find('[data-test="edit-category"]').exists()).toBe(false);
    await vi.waitFor(() => {
      expect(sent).toMatchObject([
        { type: "category.upsert", entityId: RESTAURANT.id, name: "Meals", icon: RESTAURANT.icon, baseRev: 1 },
      ]);
    });
  });

  test("says how many expenses each category has", async () => {
    const museums = { ...RESTAURANT, id: "0190d1f2-0000-7000-8000-0000000000c2", name: "Museums", position: 1 };
    await openSettings(await databaseWith({ expenses: [expenseOf(1)], categories: [RESTAURANT, museums] }));

    const counts = screen()
      .findAll('[data-test="category-expenses"]')
      .map((count) => count.text());

    expect(counts).toEqual(["1 expense", "No expenses"]);
  });

  test.each([
    [0, "It has no expenses."],
    [1, "Its expense stays in the group, without a category."],
    [2, "Its 2 expenses stay in the group, without a category."],
  ])("says before deleting a category that %i expenses lose it", async (count, message) => {
    const expenses = Array.from({ length: count }, (_, index) => expenseOf(index + 1));
    await openSettings(await databaseWith({ expenses }));

    await press("delete-category");

    expect(screen().text()).toContain(message);
  });

  test("deletes a category once confirmed, its expenses staying without one", async () => {
    const database = await databaseWith({ expenses: [expenseOf(1)] });
    const sent = serveMutations(({ mutationId }) => applied(mutationId, null, 2));
    await openSettings(database);

    await press("delete-category");
    expect(await categoriesIn(database)).toEqual(["Restaurant"]);
    await confirmDialog();

    const view = await readGroupView(database, OWNED.id);
    expect(view?.categories).toEqual([]);
    expect(view?.expenses.map(({ categoryId }) => categoryId)).toEqual([null]);
    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ type: "category.delete", entityId: RESTAURANT.id, baseRev: 1 }]);
    });
  });

  test("offers no addition at the limit of the server, until a category is deleted", async () => {
    const max = 2;
    const { limits } = serverInfo();
    server.use(
      http.get(`${API_URL}/server`, () =>
        HttpResponse.json(serverInfo({ limits: { ...limits, categoriesPerGroup: max } })),
      ),
    );
    const database = await databaseWith();
    serveMutations();
    await openSettings(database);
    const full = TEXTS.categoriesFull.replace("{max}", String(max));

    expect(screen().text()).not.toContain(full);
    await addCategory("Museums");

    await vi.waitFor(() => {
      expect(screen().text()).toContain(full);
    });
    expect(screen().find('[data-test="add-category"]').exists()).toBe(false);

    await press("delete-category");
    await confirmDialog();

    await vi.waitFor(() => {
      expect(screen().find('[data-test="add-category"]').exists()).toBe(true);
    });
  });
});

describe("archiving a group", () => {
  test("archives it for the user, then offers to restore it", async () => {
    const database = await databaseWith();
    server.use(
      http.put(`${GROUP_URL}/archive`, () => {
        server.use(
          http.get(`${API_URL}/groups`, () =>
            HttpResponse.json({ items: [listItem({ ...OWNED, archived: true }, "0")], nextCursor: null }),
          ),
        );

        return new HttpResponse(null, { status: 204 });
      }),
    );
    await openSettings(database);

    await press("archive-group");

    await vi.waitFor(() => {
      expect(screen().text()).toContain(TEXTS.restoreTitle);
    });
  });
});

describe("actions without a connection", () => {
  test("cannot be used until the connection comes back", async () => {
    await openSettings(await databaseWith());
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    window.dispatchEvent(new Event("offline"));
    await flushPromises();

    await press("delete-group");

    const button = screen().get('[data-test="delete-group"]');
    expect(button.attributes("aria-label")).toBeUndefined();
    expect(button.attributes("aria-description")).toBe(TEXTS.offline);
    expect(screen().find('[data-test="typed-title"]').exists()).toBe(false);

    onLine.mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    await flushPromises();
    await press("delete-group");

    await vi.waitFor(() => {
      expect(screen().find('[data-test="typed-title"]').exists()).toBe(true);
    });
    onLine.mockRestore();
  });
});

describe("leaving a group", () => {
  test("the owner cannot leave while the group has other members", async () => {
    await openSettings(await databaseWith());

    await press("leave-group");

    expect(screen().text()).toContain(TEXTS.leaveAsOwner);
    expect(screen().find('[data-test="confirm"]').exists()).toBe(false);
  });

  test("the owner leaves as the last member", async () => {
    const database = await databaseWith({ memberships: OWNER_ALONE });
    const departures = serveDeparture("post", `${GROUP_URL}/leave`);
    const { router } = await openSettings(database);

    await press("leave-group");
    await confirmDialog();

    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toBe("/");
    });
    expect(departures.count).toBe(1);
  });

  test("a member leaves once their changes are sent, and the local copy goes", async () => {
    const database = await databaseWith({ group: MEMBER_VIEW });
    const { router } = await openSettings(database);
    await writeChange(database, OWNED.id, { type: "group.update", title: "Unsent" });
    /* The log of the copy is already at the change, so that it is not sent twice. */
    const sent = serveMutations(({ mutationId }) => applied(mutationId, 2, 1));
    const departures = serveDeparture("post", `${GROUP_URL}/leave`);

    await press("leave-group");
    await confirmDialog();

    await vi.waitFor(async () => {
      expect(router.currentRoute.value.path).toBe("/");
      expect(await readGroupView(database, OWNED.id)).toBeNull();
    });
    expect(sent).toMatchObject([{ title: "Unsent" }]);
    expect(departures.count).toBe(1);
  });

  test("says nothing of a participant to a member who is none of them", async () => {
    const memberships: Membership[] = [
      { userId: ANA_USER, participantId: ANA.id, role: "owner" },
      { userId: BEN_USER, participantId: null, role: "member" },
    ];
    await openSettings(await databaseWith({ group: MEMBER_VIEW, memberships }));

    expect(screen().text()).toContain(TEXTS.leaveWithoutParticipant);
    expect(screen().text()).not.toContain(TEXTS.leaveDescription);
  });

  test("is refused to an owner who is none of the participants while the group has other members", async () => {
    await openSettings(await databaseWith({ memberships: ANA_WITHOUT_PARTICIPANT }));

    await press("leave-group");

    expect(screen().text()).toContain(TEXTS.leaveAsOwner);
    expect(screen().find('[data-test="confirm"]').exists()).toBe(false);
  });

  test("stays in the group when the server cannot be reached", async () => {
    const database = await databaseWith({ group: MEMBER_VIEW });
    const { router } = await openSettings(database);
    const departures = serveDeparture("post", `${GROUP_URL}/leave`);
    server.use(http.get(`${GROUP_URL}/changes`, () => HttpResponse.error()));

    await press("leave-group");
    await confirmDialog();

    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.errors.unreachable);
    });
    expect(departures.count).toBe(0);
    expect(router.currentRoute.value.path).toBe(SETTINGS_PATH);
  });
});

/** A log entry that writes the state of a membership. */
function membershipChange(seq: number, membership: Membership): Change {
  return {
    seq,
    entryId: entryIdOf(seq),
    entity: "membership",
    entityId: membership.userId,
    op: "upsert",
    rev: null,
    data: membership,
    summary: {},
    actorUserId: null,
    at: "2026-12-01T10:00:00.000Z",
  };
}

describe("transferring the ownership of a group", () => {
  test("makes the chosen member the owner, and lets the user leave", async () => {
    const database = await databaseWith();
    const bodies: unknown[] = [];
    server.use(
      http.post(`${GROUP_URL}/transfer-ownership`, async ({ request }) => {
        bodies.push(await request.json());
        const swapped: Membership[] = [
          { userId: ANA_USER, participantId: ANA.id, role: "member" },
          { userId: BEN_USER, participantId: BEN.id, role: "owner" },
        ];
        server.use(
          http.get(`${GROUP_URL}/changes`, () =>
            HttpResponse.json(
              changesPage(
                3,
                swapped.map((membership, index) => membershipChange(index + 2, membership)),
              ),
            ),
          ),
        );

        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { wrapper } = await openSettings(database);

    await press("transfer-group");
    await vi.waitFor(() => screen().get('[data-test="transfer-form"]'));
    await screen().get('[data-test="transfer-form"]').trigger("submit");
    await flushPromises();
    expect(screen().text()).toContain(TEXTS.errors.member);

    const select = selectOf(wrapper, "new-owner");
    expect(select.prop("items")).toEqual([{ value: BEN_USER, label: BEN.name }]);
    select.choose(BEN_USER);
    await screen().get('[data-test="transfer-form"]').trigger("submit");

    await vi.waitFor(() => {
      expect(screen().find('[data-test="delete-group"]').exists()).toBe(false);
    });
    expect(bodies).toEqual([{ userId: BEN_USER }]);
    expect(screen().find('[data-test="transfer-group"]').exists()).toBe(false);
    expect(screen().text()).not.toContain(TEXTS.leaveAsOwner);
  });

  test("offers the members who are none of the participants, in the order of the names of their accounts", async () => {
    const zoeUser = "01900000-0000-7000-8000-00000000eeee";
    const memberships: Membership[] = [
      ...MEMBERSHIPS,
      { userId: zoeUser, participantId: null, role: "member" },
      { userId: CHLOE_USER, participantId: null, role: "member" },
    ];
    const database = await databaseWith({ memberships });
    server.use(
      http.get(`${GROUP_URL}/members`, () =>
        HttpResponse.json([
          { userId: zoeUser, participantId: null, displayName: "Zoe Martin", avatarUrl: null },
          { userId: CHLOE_USER, participantId: null, displayName: "Chloé Petit", avatarUrl: null },
        ]),
      ),
    );
    const { wrapper } = await openSettings(database);

    await press("transfer-group");

    await vi.waitFor(() => {
      expect(selectOf(wrapper, "new-owner").prop("items")).toEqual([
        { value: BEN_USER, label: BEN.name },
        { value: CHLOE_USER, label: "Chloé Petit" },
        { value: zoeUser, label: "Zoe Martin" },
      ]);
    });
  });

  test("is refused to an owner without another member", async () => {
    await openSettings(await databaseWith({ memberships: OWNER_ALONE }));

    await press("transfer-group");

    expect(screen().text()).toContain(TEXTS.transferNobody);
    expect(screen().find('[data-test="transfer-form"]').exists()).toBe(false);
  });
});

describe("deleting a group", () => {
  test("asks for its title, then deletes it and opens the overview", async () => {
    const database = await databaseWith();
    const deletions = serveDeparture("delete", GROUP_URL);
    const { router } = await openSettings(database);

    await press("delete-group");
    await typeTitle("harbor");

    expect(screen().text()).toContain(TEXTS.errors.otherTitle);
    expect(deletions.count).toBe(0);

    await typeTitle(OWNED.title);

    await vi.waitFor(async () => {
      expect(router.currentRoute.value.path).toBe("/");
      expect(await readGroupView(database, OWNED.id)).toBeNull();
    });
    expect(deletions.count).toBe(1);
  });

  test("describes its dialog to assistive technologies", async () => {
    await openSettings(await databaseWith());

    await press("delete-group");

    const id = screen().get('[role="dialog"]').attributes("aria-describedby") ?? "";
    expect(document.getElementById(id)?.textContent).toBe(TEXTS.deleteDescription);
  });

  test("is offered to the owner only, as the transfer", async () => {
    await openSettings(await databaseWith({ group: MEMBER_VIEW }));

    expect(screen().find('[data-test="leave-group"]').exists()).toBe(true);
    expect(screen().find('[data-test="delete-group"]').exists()).toBe(false);
    expect(screen().find('[data-test="transfer-group"]').exists()).toBe(false);
  });
});

/** Answers from now on as if the owner had deleted the group on another device. */
function deleteElsewhere(): void {
  server.use(
    http.get(`${GROUP_URL}/changes`, () => errorResponse(410, "group_deleted")),
    http.get(`${API_URL}/groups`, () => HttpResponse.json({ items: [], nextCursor: null })),
  );
}

/** Finds the group deleted elsewhere only once the request to leave or delete it arrives. */
function refuseDeparture(method: "post" | "delete", url: string): void {
  server.use(
    http[method](url, () => {
      deleteElsewhere();

      return errorResponse(410, "group_deleted");
    }),
  );
}

async function leaveFromSettings(): Promise<void> {
  await press("leave-group");
  await confirmDialog();
}

async function deleteFromSettings(): Promise<void> {
  await press("delete-group");
  await typeTitle(OWNED.title);
}

describe("a group deleted elsewhere while its settings are open", () => {
  test.each([
    ["leaving it, found gone by the synchronization", MEMBER_VIEW, deleteElsewhere, leaveFromSettings],
    [
      "leaving it, found gone by the request",
      MEMBER_VIEW,
      (): void => {
        refuseDeparture("post", `${GROUP_URL}/leave`);
      },
      leaveFromSettings,
    ],
    [
      "deleting it",
      OWNED,
      (): void => {
        refuseDeparture("delete", GROUP_URL);
      },
      deleteFromSettings,
    ],
  ])("opens the overview without it nor an error after %s", async (_case, group, serveGone, depart) => {
    const database = await databaseWith({ group });
    const { wrapper, router } = await openSettings(database, WIDTHS.large);
    await vi.waitFor(() => {
      expect(wrapper.get(`nav[aria-label="${enUS.nav.label}"]`).text()).toContain(OWNED.title);
    }, SEVERAL_REQUESTS_WAIT);
    serveGone();

    await depart();

    await vi.waitFor(async () => {
      expect(router.currentRoute.value.path).toBe("/");
      expect(wrapper.text()).not.toContain(OWNED.title);
      expect(await readGroupView(database, OWNED.id)).toBeNull();
    }, SEVERAL_REQUESTS_WAIT);
    expect(screen().text()).not.toContain(enUS.errors.codes.groupDeleted);
  });

  test("stays in the group when the server refuses the departure for another reason", async () => {
    const database = await databaseWith({ group: MEMBER_VIEW });
    const { router } = await openSettings(database);
    server.use(http.post(`${GROUP_URL}/leave`, () => errorResponse(409, "ownership_transfer_required")));

    await leaveFromSettings();

    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.errors.codes.ownershipTransferRequired);
    });
    expect(router.currentRoute.value.path).toBe(SETTINGS_PATH);
  });
});
