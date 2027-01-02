import type { Change, Group, Membership } from "@spendid/client";
import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import type { Router } from "vue-router";
import { DEFAULT_CATEGORY_ICON } from "../../config/groups";
import enUS from "../../locales/en-US.json";
import { ROUTE_NAMES } from "../../router/names";
import type { LocalDatabase } from "../../sync/database";
import { readGroupView } from "../../sync/projection";
import { writeChange } from "../../sync/write";
import { API_URL, errorResponse, serverInfo, useMockedApi } from "../support/api";
import { ANA, ANA_USER, BEN, BEN_USER, CHLOE_USER, expenseOf, MEMBERSHIPS, RESTAURANT } from "../support/expenses";
import {
  listItem,
  mountShellAt,
  setWindowWidth,
  untilGroupShown,
  untilReadsEnd,
  useCleanBrowser,
  WIDTHS,
} from "../support/shell";
import { applied, changesPage, entryIdOf, rejected } from "../support/sync";
import { goOffline } from "../support/browser";
import { synchronizeCopy } from "../support/localDatabase";
import { losePage } from "../support/lostPages";
import { confirmDialog, press, screen, selectOf } from "../support/screen";
import {
  pressToastAction,
  toastElements,
  toastText,
  toastTexts,
  untilOnlyToastIs,
  untilToastOf,
} from "../support/toasts";
import { serveMutations, TRIP, TRIP_URL, tripDatabase, type TripContent } from "../support/trip";

const server = useMockedApi();
useCleanBrowser();

const MEMBER_VIEW: Group = { ...TRIP, userId: BEN_USER, role: "member", participantId: BEN.id };
const SETTINGS_PATH = `/groups/${TRIP.id}/settings`;
const TEXTS = enUS.settings;
const OWNER_ALONE = MEMBERSHIPS.filter(({ role }) => role === "owner");

/** A local copy that holds the group, which the list of groups has too. */
async function databaseWith(content: TripContent = {}): Promise<LocalDatabase> {
  const { group = TRIP } = content;
  const database = await tripDatabase(server, content);
  server.use(
    http.get(`${API_URL}/groups`, () => HttpResponse.json({ items: [listItem(group, "0")], nextCursor: null })),
  );

  return database;
}

/** The settings opened on a page. */
interface OpenedSettings {
  wrapper: VueWrapper;
  router: Router;
}

/**
 * Opens the settings of the group.
 *
 * The synchronization of the opening is over by then: it would send a change written meanwhile, which the mocked server
 * never lists among its changes, so the next synchronization would send it again.
 */
async function openSettings(database: LocalDatabase, width: number = WIDTHS.phone): Promise<OpenedSettings> {
  setWindowWidth(width);
  const mounted = await mountShellAt(SETTINGS_PATH, undefined, database);
  await untilGroupShown(mounted.wrapper);
  await vi.waitFor(() => {
    expect(screen().find('[data-test="group-settings"]').exists()).toBe(true);
  });
  await untilReadsEnd(mounted.wrapper);

  return mounted;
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

async function typeTitle(title: string): Promise<void> {
  const field = await vi.waitFor(() => screen().get('[data-test="typed-title"]'));
  await field.setValue(title);
  await screen().get('[data-test="delete-form"]').trigger("submit");
  await flushPromises();
}

async function categoriesIn(database: LocalDatabase): Promise<string[]> {
  return (await readGroupView(database, TRIP.id))?.categories.map(({ name }) => name) ?? [];
}

/** Answers that the group is gone, and counts the requests to a path that make it so. */
function serveDeparture(method: "post" | "delete", url: string): { count: number } {
  const requests = { count: 0 };
  server.use(
    http[method](url, () => {
      requests.count += 1;
      server.use(http.get(`${TRIP_URL}/changes`, () => errorResponse(410, "group_deleted")));

      return new HttpResponse(null, { status: 204 });
    }),
  );

  return requests;
}

describe("settings of a group", () => {
  test("change through the outbox, sending only what changed", async () => {
    const database = await databaseWith();
    const sent = serveMutations(server);
    await openSettings(database);

    await screen().get('[data-test="group-settings"] textarea').setValue("  Two weeks  ");
    await saveSettings();

    expect((await readGroupView(database, TRIP.id))?.group.description).toBe("Two weeks");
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
    serveMutations(server, ({ mutationId }) => {
      const renamed = listItem({ ...TRIP, title: "Porto" }, "0");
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

  test("saved while the server cannot be reached, are said to be kept rather than failed", async () => {
    const database = await databaseWith();
    const { wrapper } = await openSettings(database);
    server.use(http.all(`${API_URL}/*`, () => HttpResponse.error()));

    await screen().get('[data-test="group-settings"] input').setValue("Porto");
    await saveSettings();

    expect(toastText(await untilToastOf("info"), "title")).toBe(enUS.toasts.changesKept.title);
    await untilReadsEnd(wrapper);
    expect(toastElements()).toHaveLength(1);
    expect((await readGroupView(database, TRIP.id))?.group.title).toBe("Porto");
  });

  test("refuse an empty title, without writing", async () => {
    const database = await databaseWith();
    await openSettings(database);

    await screen().get('[data-test="group-settings"] input').setValue("  ");
    await saveSettings();

    expect(screen().text()).toContain(enUS.groupForm.errors.required);
    expect((await readGroupView(database, TRIP.id))?.group.title).toBe(TRIP.title);
  });

  test("take a change made elsewhere, except in a field being edited", async () => {
    const database = await databaseWith();
    serveMutations(server);
    await openSettings(database);
    const title = screen().get<HTMLInputElement>('[data-test="group-settings"] input');
    const description = screen().get<HTMLTextAreaElement>('[data-test="group-settings"] textarea');

    await title.setValue("Mine");
    await writeChange(database, TRIP.id, { type: "group.update", title: "Theirs", description: "Theirs" });

    await vi.waitFor(() => {
      expect(description.element.value).toBe("Theirs");
    });
    expect(title.element.value).toBe("Mine");
  });
});

/** The log entry of the group once its title is changed. */
const RENAMED: Change = {
  seq: 2,
  entryId: entryIdOf(2),
  entity: "group",
  entityId: TRIP.id,
  op: "upsert",
  rev: 2,
  data: { ...TRIP, title: "Porto", rev: 2, changeSeq: 2 },
  summary: {},
  actorUserId: ANA_USER,
  at: "2026-12-01T10:00:00.000Z",
};

describe("currency of a group", () => {
  test("is locked once the group has an expense", async () => {
    const { wrapper } = await openSettings(await databaseWith({ expenses: [expenseOf(1)] }));

    expect(selectOf(wrapper, "currency").prop("disabled")).toBe(true);
  });

  test("changes while the group has no expense", async () => {
    const database = await databaseWith();
    const sent = serveMutations(server);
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
    const sent = serveMutations(server, (mutation) => {
      if ("currencyCode" in mutation) {
        return rejected(mutation.mutationId, "currency_locked");
      }

      /* Each of the two changes starts a synchronization: the second one sends again a title that no change lists. */
      server.use(http.get(`${TRIP_URL}/changes`, () => HttpResponse.json(changesPage(2, [RENAMED]))));

      return applied(mutation.mutationId, 2, 2);
    });
    const { wrapper } = await openSettings(database);

    await screen().get('[data-test="group-settings"] input').setValue("Porto");
    selectOf(wrapper, "currency").choose("USD");
    await saveSettings();

    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.errors.codes.currencyLocked);
    });
    expect(sent).toMatchObject([{ title: "Porto" }, { currencyCode: "USD", baseRev: 2 }]);
    expect((await readGroupView(database, TRIP.id))?.group.currencyCode).toBe("EUR");
    await vi.waitFor(() => {
      expect(selectOf(wrapper, "currency").prop("modelValue")).toBe("EUR");
    });
  });
});

/** The log entry of the category once another member renames it. */
const CATEGORY_RENAMED: Change = {
  seq: 2,
  entryId: entryIdOf(2),
  entity: "category",
  entityId: RESTAURANT.id,
  op: "upsert",
  rev: 2,
  data: { ...RESTAURANT, name: "Groceries", rev: 2 },
  summary: {},
  actorUserId: BEN_USER,
  at: "2026-12-01T10:00:00.000Z",
};

describe("categories of a group", () => {
  test("adds a category through the outbox, with an icon", async () => {
    const database = await databaseWith();
    const sent = serveMutations(server);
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
    const sent = serveMutations(server);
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

  test("keeps the name another member gave a category while its editor was open, when only the icon changes", async () => {
    const database = await databaseWith();
    const sent = serveMutations(server);
    await openSettings(database);
    await press("open-category-editor");

    server.use(http.get(`${TRIP_URL}/changes`, () => HttpResponse.json(changesPage(2, [CATEGORY_RENAMED]))));
    await synchronizeCopy(database, TRIP.id);
    await vi.waitFor(() => {
      expect(
        screen()
          .find(`[aria-label="${TEXTS.renameCategory.replace("{name}", "Groceries")}"]`)
          .exists(),
      ).toBe(true);
    });
    const form = screen().get('[data-test="edit-category"]');
    await form.get('[data-test="emoji-picker"]').trigger("click");
    await press("emoji");
    await form.trigger("submit");

    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ type: "category.upsert", entityId: RESTAURANT.id, name: "Groceries", baseRev: 2 }]);
    });
    expect(sent).not.toMatchObject([{ icon: RESTAURANT.icon }]);
  });

  test("says before deleting a category how many expenses lose it", async () => {
    await openSettings(await databaseWith({ expenses: [expenseOf(1), expenseOf(2)] }));

    await press("delete-category");

    /* The row of the category, behind the dialog, counts them too. */
    await vi.waitFor(() => {
      expect(screen().get('[role="dialog"]').text()).toContain("2 expenses");
    });
  });

  test("deletes a category once confirmed, its expenses staying without one", async () => {
    const database = await databaseWith({ expenses: [expenseOf(1)] });
    const sent = serveMutations(server, ({ mutationId }) => applied(mutationId, null, 2));
    await openSettings(database);

    await press("delete-category");
    expect(await categoriesIn(database)).toEqual(["Restaurant"]);
    await confirmDialog();

    const view = await readGroupView(database, TRIP.id);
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
    serveMutations(server);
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
      http.put(`${TRIP_URL}/archive`, () => {
        server.use(
          http.get(`${API_URL}/groups`, () =>
            HttpResponse.json({ items: [listItem({ ...TRIP, archived: true }, "0")], nextCursor: null }),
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

describe("the toast of an archiving", () => {
  test("offers to undo it", async () => {
    const requests: string[] = [];
    const answer = (request: string) => (): HttpResponse<null> => {
      requests.push(request);

      return new HttpResponse(null, { status: 204 });
    };
    const database = await databaseWith();
    server.use(
      http.put(`${TRIP_URL}/archive`, answer("archive")),
      http.delete(`${TRIP_URL}/archive`, answer("restore")),
    );
    await openSettings(database);

    await press("archive-group");
    pressToastAction(await untilToastOf("success"), enUS.home.undo);

    await vi.waitFor(() => {
      expect(requests).toEqual(["archive", "restore"]);
    });
  });

  test("names the group that could not be archived", async () => {
    const database = await databaseWith();
    server.use(http.put(`${TRIP_URL}/archive`, () => HttpResponse.error()));
    await openSettings(database);

    await press("archive-group");

    await vi.waitFor(() => {
      expect(toastTexts()).toContain(enUS.home.archiveFailed.replace("{group}", TRIP.title));
    });
  });
});

describe("actions without a connection", () => {
  test("cannot be used until the connection comes back", async () => {
    await openSettings(await databaseWith());
    const comeBackOnline = await goOffline();

    await press("delete-group");

    expect(screen().find('[data-test="typed-title"]').exists()).toBe(false);

    await comeBackOnline();
    await press("delete-group");

    await vi.waitFor(() => {
      expect(screen().find('[data-test="typed-title"]').exists()).toBe(true);
    });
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
    const departures = serveDeparture("post", `${TRIP_URL}/leave`);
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
    await writeChange(database, TRIP.id, { type: "group.update", title: "Unsent" });
    /* The log of the copy is already at the change, so that it is not sent twice. */
    const sent = serveMutations(server, ({ mutationId }) => applied(mutationId, 2, 1));
    const departures = serveDeparture("post", `${TRIP_URL}/leave`);

    await press("leave-group");
    await confirmDialog();

    await vi.waitFor(async () => {
      expect(router.currentRoute.value.path).toBe("/");
      expect(await readGroupView(database, TRIP.id)).toBeNull();
    });
    expect(sent).toMatchObject([{ title: "Unsent" }]);
    expect(departures.count).toBe(1);
  });

  test("stays in the group when the server cannot be reached", async () => {
    const database = await databaseWith({ group: MEMBER_VIEW });
    const { router } = await openSettings(database);
    const departures = serveDeparture("post", `${TRIP_URL}/leave`);
    server.use(http.get(`${TRIP_URL}/changes`, () => HttpResponse.error()));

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
      http.post(`${TRIP_URL}/transfer-ownership`, async ({ request }) => {
        bodies.push(await request.json());
        const swapped: Membership[] = [
          { userId: ANA_USER, participantId: ANA.id, role: "member" },
          { userId: BEN_USER, participantId: BEN.id, role: "owner" },
        ];
        server.use(
          http.get(`${TRIP_URL}/changes`, () =>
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
      http.get(`${TRIP_URL}/members`, () =>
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

    expect(screen().find('[data-test="transfer-form"]').exists()).toBe(false);
  });
});

describe("deleting a group", () => {
  test("asks for its title, then deletes it and opens the overview", async () => {
    const database = await databaseWith();
    const deletions = serveDeparture("delete", TRIP_URL);
    const { router } = await openSettings(database);

    await press("delete-group");
    await typeTitle("harbor");

    expect(screen().text()).toContain(TEXTS.errors.otherTitle);
    expect(deletions.count).toBe(0);

    await typeTitle(TRIP.title);

    await vi.waitFor(async () => {
      expect(router.currentRoute.value.path).toBe("/");
      expect(await readGroupView(database, TRIP.id)).toBeNull();
    });
    expect(deletions.count).toBe(1);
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
    http.get(`${TRIP_URL}/changes`, () => errorResponse(410, "group_deleted")),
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
  await typeTitle(TRIP.title);
}

describe("a group deleted elsewhere while its settings are open", () => {
  test.each([
    ["leaving it, found gone by the synchronization", MEMBER_VIEW, deleteElsewhere, leaveFromSettings],
    [
      "leaving it, found gone by the request",
      MEMBER_VIEW,
      (): void => {
        refuseDeparture("post", `${TRIP_URL}/leave`);
      },
      leaveFromSettings,
    ],
    [
      "deleting it",
      TRIP,
      (): void => {
        refuseDeparture("delete", TRIP_URL);
      },
      deleteFromSettings,
    ],
  ])("opens the overview without it nor an error after %s", async (_case, group, serveGone, depart) => {
    const database = await databaseWith({ group });
    const { wrapper, router } = await openSettings(database, WIDTHS.large);
    await vi.waitFor(() => {
      expect(wrapper.get(`nav[aria-label="${enUS.nav.label}"]`).text()).toContain(TRIP.title);
    });
    serveGone();

    await depart();

    await vi.waitFor(async () => {
      expect(router.currentRoute.value.path).toBe("/");
      expect(wrapper.text()).not.toContain(TRIP.title);
      expect(await readGroupView(database, TRIP.id)).toBeNull();
    });
    expect(screen().text()).not.toContain(enUS.errors.codes.groupDeleted);
  });

  test("forgets the group that the user left even when the overview cannot be loaded", async () => {
    const database = await databaseWith({ group: MEMBER_VIEW });
    const { wrapper, router } = await openSettings(database, WIDTHS.large);
    const departures = serveDeparture("post", `${TRIP_URL}/leave`);
    losePage(server, router, ROUTE_NAMES.home);

    await leaveFromSettings();

    await untilOnlyToastIs(enUS.errors.unreachable);
    await vi.waitFor(async () => {
      expect(await readGroupView(database, TRIP.id)).toBeNull();
      expect(wrapper.text()).toContain(enUS.sync.gone);
    });
    expect(departures.count).toBe(1);
  });

  test("stays in the group when the server refuses the departure for another reason", async () => {
    const database = await databaseWith({ group: MEMBER_VIEW });
    const { router } = await openSettings(database);
    server.use(http.post(`${TRIP_URL}/leave`, () => errorResponse(409, "ownership_transfer_required")));

    await leaveFromSettings();

    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.errors.codes.ownershipTransferRequired);
    });
    expect(router.currentRoute.value.path).toBe(SETTINGS_PATH);
  });
});
