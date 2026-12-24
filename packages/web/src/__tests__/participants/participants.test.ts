import type {
  Change,
  Expense,
  Group,
  MemberProfile,
  Membership,
  Mutation,
  MutationResult,
  Participant,
} from "@spendid/client";
import { DOMWrapper, flushPromises, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, onTestFinished, test, vi } from "vitest";
import enUS from "../../locales/en-US.json";
import type { LocalDatabase } from "../../sync/database";
import { readGroupView } from "../../sync/projection";
import { synchronizeGroup } from "../../sync/synchronize";
import { API_URL, errorResponse, useMockedApi } from "../support/api";
import {
  ANA,
  ANA_USER,
  ANA_WITHOUT_PARTICIPANT,
  BEN,
  BEN_USER,
  CHLOE,
  CHLOE_USER,
  DAN,
  expenseOf,
  tripEntities,
  tripIn,
} from "../support/expenses";
import { emptyLocalDatabase } from "../support/localDatabase";
import {
  mountShellAt,
  setWindowWidth,
  shellHandlers,
  untilGroupShown,
  useCleanBrowser,
  WIDTHS,
} from "../support/shell";
import { applied, batchOf, changesPage, entryIdOf, rejected, snapshotPage } from "../support/sync";
import { clearToasts, toastText, untilToastOf } from "../support/toasts";

const server = useMockedApi();
useCleanBrowser();
afterEach(clearToasts);

const OWNED = tripIn("EUR");
const GROUP_URL = `${API_URL}/groups/${OWNED.id}`;
const PARTICIPANTS_PATH = `/groups/${OWNED.id}/participants`;
const INVITE_PATH = `/groups/${OWNED.id}/expenses?dialog=invite`;

/** Chloé paid nothing and owes nothing: only Ana and Ben share this expense. */
const ANA_AND_BEN = expenseOf(1, {
  shares: [
    { participantId: ANA.id, shareMinor: 4500 },
    { participantId: BEN.id, shareMinor: 4500 },
  ],
});

/** A local copy that holds the group, as its owner or a member reads it. */
async function databaseWith(
  group: Group = OWNED,
  expenses: Expense[] = [ANA_AND_BEN],
  participants: Participant[] = [ANA, BEN, CHLOE, DAN],
  memberships?: Membership[],
): Promise<LocalDatabase> {
  const database = emptyLocalDatabase();
  server.use(
    http.get(`${GROUP_URL}/snapshot`, () =>
      HttpResponse.json(snapshotPage(group, 1, tripEntities(expenses, participants, memberships))),
    ),
    http.get(`${GROUP_URL}/changes`, () => HttpResponse.json(changesPage(1))),
    ...shellHandlers(),
  );
  await synchronizeGroup({ database, groupId: group.id, report: () => undefined });

  return database;
}

/** Address of the photo of Ana's account. */
const ANA_PHOTO = `/v1/users/${ANA_USER}/avatar`;

/** Ana's account, without a photo. */
const ANA_PROFILE: MemberProfile = {
  userId: ANA_USER,
  participantId: ANA.id,
  displayName: "Ana Lima",
  avatarUrl: null,
};

/** Address of the photo of Ben's account, without its version. */
const BEN_PHOTO = `/v1/users/${BEN_USER}/avatar`;

/** Ben's account, without a photo. */
const BEN_PROFILE: MemberProfile = {
  userId: BEN_USER,
  participantId: BEN.id,
  displayName: "Benjamin Roux",
  avatarUrl: null,
};

/** Chloé's account, once it has joined the group. */
const CHLOE_PROFILE: MemberProfile = {
  userId: CHLOE_USER,
  participantId: CHLOE.id,
  displayName: "Chloé Petit",
  avatarUrl: null,
};

/** Writes into the local copy that Chloé's account joined the group, as a synchronization does. */
async function joinAsChloe(database: LocalDatabase): Promise<void> {
  await database.memberships.put({
    groupId: OWNED.id,
    id: CHLOE_USER,
    entity: { userId: CHLOE_USER, participantId: CHLOE.id, role: "member" },
  });
}

/** The log entry of Ana, the owner, who stopped being a participant. */
const ANA_UNLINKED: Change = {
  seq: 2,
  entryId: entryIdOf(2),
  entity: "membership",
  entityId: ANA_USER,
  op: "upsert",
  rev: null,
  data: { userId: ANA_USER, participantId: null, role: "owner" },
  summary: {},
  actorUserId: ANA_USER,
  at: "2026-12-01T10:00:00.000Z",
};

/** Tells the page that its window shows again. */
function comeBackToWindow(): void {
  document.dispatchEvent(new Event("visibilitychange"));
}

/** Answers the reads of the member accounts of the group with these. */
function serveMemberProfiles(profiles: MemberProfile[]): void {
  server.use(http.get(`${GROUP_URL}/members`, () => HttpResponse.json(profiles)));
}

/** What a linked participant tells of the account behind it. */
function linkedTo(name: string): string {
  return enUS.participants.linkedTo.replace("{name}", name);
}

/** Answers each batch of mutations, and keeps them. */
function serveMutations(answer: (mutation: Mutation) => MutationResult): Mutation[][] {
  const batches: Mutation[][] = [];
  server.use(
    http.post(`${GROUP_URL}/mutations`, async ({ request }) => {
      const batch = await batchOf(request);
      batches.push(batch);

      return HttpResponse.json({ results: batch.map(answer) });
    }),
  );

  return batches;
}

async function openParticipants(database: LocalDatabase, width: number = WIDTHS.phone): Promise<VueWrapper> {
  setWindowWidth(width);
  const { wrapper } = await mountShellAt(PARTICIPANTS_PATH, undefined, database);
  await untilGroupShown(wrapper);
  await vi.waitFor(() => {
    expect(screen().find('[data-test="participant"]').exists()).toBe(true);
  });

  return wrapper;
}

async function openInvite(database: LocalDatabase): Promise<VueWrapper> {
  setWindowWidth(WIDTHS.phone);
  const { wrapper } = await mountShellAt(INVITE_PATH, undefined, database);
  await untilGroupShown(wrapper);
  await vi.waitFor(() => {
    expect(screen().find('[data-test="invitation-link"]').exists()).toBe(true);
  });

  return wrapper;
}

/** A browser that draws on a canvas, which the test environment does not. */
function stubCanvas(): void {
  const context = { fillRect: vi.fn(), scale: vi.fn(), translate: vi.fn(), fill: vi.fn() };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The drawing calls are all that is used of it.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => {
    done(new Blob(["png"], { type: "image/png" }));
  });
  vi.stubGlobal("Path2D", vi.fn());
}

/** Makes every write of the outbox fail, as a full or a broken database does. */
function breakOutbox(database: LocalDatabase): void {
  vi.spyOn(database.outbox, "add").mockRejectedValue(new Error("The database is full."));
}

const stubbed: string[] = [];

/** Gives the navigator of the test environment what it lacks, until the end of the test. */
function stubNavigator(member: string, value: unknown): void {
  Object.defineProperty(navigator, member, { value, configurable: true });
  stubbed.push(member);
}

/** A clipboard that takes images, answering each write as given. */
function stubImageClipboard(write: (items: ClipboardItem[]) => Promise<void>): void {
  vi.stubGlobal(
    "ClipboardItem",
    class {
      constructor(readonly data: Record<string, Promise<Blob>>) {}
    },
  );
  stubNavigator("clipboard", { write });
}

/** The whole document: dialogs and menus are drawn outside of the mounted application. */
function screen(): DOMWrapper<HTMLElement> {
  return new DOMWrapper(document.body);
}

function rowOf(name: string): DOMWrapper<Element> {
  const row = screen()
    .findAll('[data-test="participant"]')
    .find((candidate) => candidate.find('[data-test="participant-label"]').text().startsWith(name));

  if (row === undefined) {
    throw new Error(`No participant is named "${name}".`);
  }

  return row;
}

/** The items of the menu of a participant, once it is open. */
async function menuOf(name: string): Promise<HTMLElement[]> {
  const button = rowOf(name).get('[data-test="participant-actions"]');
  button.element.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }));
  await button.trigger("click");

  return await vi.waitFor(() => {
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items.length).toBeGreaterThan(0);

    return items;
  });
}

async function menuItem(name: string, label: string): Promise<HTMLElement> {
  const item = (await menuOf(name)).find((element) => element.textContent?.includes(label));

  if (item === undefined) {
    throw new Error(`The menu of "${name}" has no "${label}".`);
  }

  return item;
}

async function confirmDialog(): Promise<void> {
  const button = await vi.waitFor(() => screen().get('[data-test="confirm"]'));
  await button.trigger("click");
  await flushPromises();
}

async function addParticipant(name: string): Promise<void> {
  await screen().get<HTMLInputElement>('[data-test="new-participant-name"]').setValue(name);
  await screen().get('[data-test="add-participant"]').trigger("submit");
  await flushPromises();
}

async function namesIn(database: LocalDatabase): Promise<string[]> {
  const view = await readGroupView(database, OWNED.id);

  return view?.participants.map(({ name }) => name).toSorted() ?? [];
}

describe("participants of a group", () => {
  test.each([
    ["a narrow window, in its page", WIDTHS.phone],
    ["a large window, in the panel", WIDTHS.large],
  ])("tell on %s who is linked to an account, who owns the group and which one is me", async (_case, width) => {
    await openParticipants(await databaseWith(), width);

    const { owner, linked, archived } = enUS.participants;
    expect(rowOf("Ana").text()).toContain(enUS.participant.meHint);
    expect(rowOf("Ana").text()).toContain(owner);
    expect(rowOf("Ana").text()).toContain(linked);
    expect(rowOf("Ben").text()).toContain(linked);
    expect(rowOf("Ben").text()).not.toContain(owner);
    expect(rowOf("Chloé").find('[data-test="participant-account"]').exists()).toBe(false);
    expect(rowOf("Dan").text()).toContain(archived);
  });

  test("shows the name and the photo of the account linked to a participant, or its initials without a photo", async () => {
    const database = await databaseWith();
    serveMemberProfiles([{ ...ANA_PROFILE, avatarUrl: ANA_PHOTO }, BEN_PROFILE]);
    await openParticipants(database);

    await vi.waitFor(() => {
      expect(rowOf("Ana").text()).toContain(linkedTo("Ana Lima"));
    });
    expect(rowOf("Ana").get('[data-test="member-avatar"]').attributes("src")).toBe(ANA_PHOTO);
    expect(rowOf("Ben").text()).toContain(linkedTo("Benjamin Roux"));
    expect(rowOf("Ben").get('[data-test="member-avatar"]').text()).toBe("BR");
    expect(rowOf("Chloé").find('[data-test="member-avatar"]').exists()).toBe(false);
    expect(rowOf("Chloé").find('[data-test="participant-account"]').exists()).toBe(false);
  });

  test("reads the name of an account again each time the participants show", async () => {
    const database = await databaseWith();
    serveMemberProfiles([ANA_PROFILE]);
    setWindowWidth(WIDTHS.phone);
    const { router } = await mountShellAt(PARTICIPANTS_PATH, undefined, database);
    await vi.waitFor(() => {
      expect(rowOf("Ana").text()).toContain(linkedTo("Ana Lima"));
    });

    serveMemberProfiles([{ ...ANA_PROFILE, displayName: "Ana Renamed" }]);
    await router.push(`/groups/${OWNED.id}/expenses`);
    await router.push(PARTICIPANTS_PATH);

    await vi.waitFor(() => {
      expect(rowOf("Ana").text()).toContain(linkedTo("Ana Renamed"));
    });
  });

  test("shows the participants without the server, with initials and no alert", async () => {
    const database = await databaseWith();
    server.use(http.get(`${GROUP_URL}/members`, () => HttpResponse.error()));
    await openParticipants(database);
    await flushPromises();

    expect(rowOf("Ben").text()).toContain(enUS.participants.linked);
    expect(rowOf("Ben").get('[data-test="member-avatar"]').text()).toBe("B");
    expect(screen().find('[role="alert"]').exists()).toBe(false);
  });

  test("shows initials for a photo that cannot be loaded, and loads it again once the accounts are read again", async () => {
    const database = await databaseWith();
    serveMemberProfiles([{ ...ANA_PROFILE, avatarUrl: ANA_PHOTO }]);
    await openParticipants(database);
    const photo = await vi.waitFor(() => rowOf("Ana").get('img[data-test="member-avatar"]'));

    await photo.trigger("error");

    expect(rowOf("Ana").find("img").exists()).toBe(false);
    expect(rowOf("Ana").get('[data-test="member-avatar"]').text()).toBe("AL");

    comeBackToWindow();

    await vi.waitFor(() => {
      expect(rowOf("Ana").get("img").attributes("src")).toBe(ANA_PHOTO);
    });
  });

  test("shows the new photo of another member when the window comes back", async () => {
    const database = await databaseWith();
    serveMemberProfiles([{ ...BEN_PROFILE, avatarUrl: `${BEN_PHOTO}?version=1` }]);
    await openParticipants(database);
    await vi.waitFor(() => {
      expect(rowOf("Ben").get("img").attributes("src")).toBe(`${BEN_PHOTO}?version=1`);
    });

    serveMemberProfiles([{ ...BEN_PROFILE, avatarUrl: `${BEN_PHOTO}?version=2` }]);
    comeBackToWindow();

    await vi.waitFor(() => {
      expect(rowOf("Ben").get("img").attributes("src")).toBe(`${BEN_PHOTO}?version=2`);
    });
  });

  test.each([
    ["not_found", 404],
    ["group_deleted", 410],
  ])(
    "reports no failure when the accounts are refused with %s, which the synchronization handles",
    async (code, status) => {
      const database = await databaseWith();
      let reads = 0;
      server.use(
        http.get(`${GROUP_URL}/members`, () => {
          reads += 1;

          return errorResponse(status, code);
        }),
      );
      await openParticipants(database);
      await vi.waitFor(() => {
        expect(reads).toBe(1);
      });
      await flushPromises();

      expect(screen().find('[role="alert"]').exists()).toBe(false);
    },
  );

  test("reads the accounts again when one joins and when one leaves", async () => {
    const database = await databaseWith();
    serveMemberProfiles([ANA_PROFILE, BEN_PROFILE]);
    await openParticipants(database);
    await vi.waitFor(() => {
      expect(rowOf("Ben").text()).toContain(linkedTo("Benjamin Roux"));
    });

    serveMemberProfiles([ANA_PROFILE, BEN_PROFILE, CHLOE_PROFILE]);
    await joinAsChloe(database);

    await vi.waitFor(() => {
      expect(rowOf("Chloé").text()).toContain(linkedTo("Chloé Petit"));
    });

    serveMemberProfiles([{ ...ANA_PROFILE, displayName: "Ana Renamed" }, BEN_PROFILE]);
    await database.memberships.delete([OWNED.id, CHLOE_USER]);

    await vi.waitFor(() => {
      expect(rowOf("Ana").text()).toContain(linkedTo("Ana Renamed"));
    });
    expect(rowOf("Chloé").find('[data-test="participant-account"]').exists()).toBe(false);
  });

  test("keeps the accounts read before when the read that follows an arrival fails", async () => {
    const database = await databaseWith();
    serveMemberProfiles([ANA_PROFILE]);
    await openParticipants(database);
    await vi.waitFor(() => {
      expect(rowOf("Ana").text()).toContain(linkedTo("Ana Lima"));
    });
    let failures = 0;
    server.use(
      http.get(`${GROUP_URL}/members`, () => {
        failures += 1;

        return HttpResponse.error();
      }),
    );

    await joinAsChloe(database);

    await vi.waitFor(() => {
      expect(rowOf("Chloé").text()).toContain(enUS.participants.linked);
      expect(failures).toBe(1);
    });
    await flushPromises();
    expect(rowOf("Ana").text()).toContain(linkedTo("Ana Lima"));
  });

  test("adds a participant through the outbox", async () => {
    const database = await databaseWith();
    const batches = serveMutations((mutation) => applied(mutation.mutationId, 1, 2));
    await openParticipants(database);

    await addParticipant("Eve");

    expect(await namesIn(database)).toContain("Eve");
    await vi.waitFor(() => {
      expect(batches.flat()).toMatchObject([{ type: "participant.upsert", name: "Eve" }]);
    });
  });

  test("refuses to add a name that an active participant has, whatever the case", async () => {
    const database = await databaseWith();
    await openParticipants(database);

    await addParticipant("  ben ");

    expect(screen().text()).toContain(enUS.participants.errors.nameTaken.replace("{name}", "ben"));
    expect(await namesIn(database)).toEqual(["Ana", "Ben", "Chloé", "Dan"]);
  });

  test("lets an archived participant's name be given again", async () => {
    const database = await databaseWith();
    serveMutations((mutation) => applied(mutation.mutationId, 1, 2));
    await openParticipants(database);

    await addParticipant("Dan");

    expect(await namesIn(database)).toEqual(["Ana", "Ben", "Chloé", "Dan", "Dan"]);
  });

  test("renames a participant, refusing a name taken by another one", async () => {
    const database = await databaseWith();
    serveMutations((mutation) => applied(mutation.mutationId, 2, 2));
    await openParticipants(database);

    await rowOf("Chloé").get('[data-test="rename"]').trigger("click");
    const field = await vi.waitFor(() => screen().get<HTMLInputElement>('[data-test="participant-name"]'));
    await field.setValue("ANA");
    await screen().get("form#participant-name").trigger("submit");
    await flushPromises();

    expect(screen().text()).toContain(enUS.participants.errors.nameTaken.replace("{name}", "ANA"));

    await field.setValue("Zoé");
    await screen().get("form#participant-name").trigger("submit");
    await flushPromises();

    expect(await namesIn(database)).toEqual(["Ana", "Ben", "Dan", "Zoé"]);
  });
});

describe("archiving and deleting a participant", () => {
  test("refuses to delete a participant used by an expense, and archives it instead", async () => {
    const database = await databaseWith(OWNED, [expenseOf(1)]);
    const batches = serveMutations((mutation) => applied(mutation.mutationId, 2, 2));
    await openParticipants(database);

    const [archiving, deletion] = await menuOf("Chloé");

    expect(deletion?.textContent).toContain(enUS.participants.delete);
    expect(deletion?.getAttribute("aria-disabled")).toBe("true");
    expect(deletion?.textContent).toContain(enUS.participants.inUse);

    archiving?.click();
    await flushPromises();

    await vi.waitFor(() => {
      expect(batches.flat()).toMatchObject([{ type: "participant.upsert", entityId: CHLOE.id, archived: true }]);
    });
  });

  test("asks no confirmation to delete a used participant from its row, and says why", async () => {
    await openParticipants(await databaseWith(OWNED, [expenseOf(1)]), WIDTHS.large);

    const button = rowOf("Chloé").get(`button[aria-disabled="true"]`);
    await button.trigger("click");
    await flushPromises();

    expect(button.attributes("aria-label")).toBe(enUS.participants.inUse);
    expect(screen().find('[data-test="confirm"]').exists()).toBe(false);
  });

  test("deletes an unused participant from its row, once confirmed", async () => {
    const database = await databaseWith();
    serveMutations((mutation) => applied(mutation.mutationId, null, 2));
    await openParticipants(database, WIDTHS.large);

    await rowOf("Chloé")
      .get(`button[aria-label="${enUS.participants.deleteNamed.replace("{name}", "Chloé")}"]`)
      .trigger("click");
    await confirmDialog();

    expect(await namesIn(database)).toEqual(["Ana", "Ben", "Dan"]);
  });

  test("deletes a participant that nothing uses, once confirmed", async () => {
    const database = await databaseWith();
    const batches = serveMutations((mutation) => applied(mutation.mutationId, null, 2));
    await openParticipants(database);

    (await menuItem("Chloé", enUS.participants.delete)).click();
    await confirmDialog();

    expect(await namesIn(database)).toEqual(["Ana", "Ben", "Dan"]);
    await vi.waitFor(() => {
      expect(batches.flat()).toMatchObject([{ type: "participant.delete", entityId: CHLOE.id, baseRev: 1 }]);
    });
  });

  test("offers neither to archive nor to delete a participant linked to an account", async () => {
    await openParticipants(await databaseWith());

    const labels = (await menuOf("Ben")).map((item) => item.textContent);

    expect(labels).toEqual([enUS.participants.unlinkAccount, enUS.participants.removeAccount]);
  });

  test("shows the refusal of the server when an expense came to use the deleted participant", async () => {
    const database = await databaseWith();
    serveMutations((mutation) => rejected(mutation.mutationId, "participant_in_use"));
    await openParticipants(database);

    (await menuItem("Chloé", enUS.participants.delete)).click();
    await confirmDialog();

    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.errors.codes.participantInUse);
    });
  });

  test("reactivates an archived participant whose name is free", async () => {
    const database = await databaseWith();
    const batches = serveMutations((mutation) => applied(mutation.mutationId, 2, 2));
    await openParticipants(database);

    (await menuItem("Dan", enUS.participants.reactivate)).click();
    await flushPromises();

    await vi.waitFor(() => {
      expect(batches.flat()).toMatchObject([{ type: "participant.upsert", entityId: DAN.id, archived: false }]);
    });
  });

  test("asks for another name to reactivate a participant whose name is taken", async () => {
    const danAgain: Participant = { ...CHLOE, name: "dan" };
    const database = await databaseWith(OWNED, [ANA_AND_BEN], [ANA, BEN, danAgain, DAN]);
    const batches = serveMutations((mutation) => applied(mutation.mutationId, 2, 2));
    await openParticipants(database);

    (await menuItem("Dan", enUS.participants.reactivate)).click();
    const field = await vi.waitFor(() => screen().get<HTMLInputElement>('[data-test="participant-name"]'));

    expect(screen().text()).toContain(enUS.participants.reactivateDescription.replace("{name}", "Dan"));
    expect(batches).toEqual([]);

    await screen().get("form#participant-name").trigger("submit");
    await flushPromises();

    expect(screen().text()).toContain(enUS.participants.errors.nameTaken.replace("{name}", "Dan"));

    await field.setValue("Daniel");
    await screen().get("form#participant-name").trigger("submit");
    await flushPromises();

    await vi.waitFor(() => {
      expect(batches.flat()).toMatchObject([
        { type: "participant.upsert", entityId: DAN.id, name: "Daniel", archived: false },
      ]);
    });
  });
});

describe("a change that the outbox cannot take", () => {
  test("is said, and keeps the typed name of a new participant", async () => {
    const database = await databaseWith();
    breakOutbox(database);
    await openParticipants(database);

    await addParticipant("Eve");

    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.errors.unexpected);
    });
    expect(screen().get<HTMLInputElement>('[data-test="new-participant-name"]').element.value).toBe("Eve");
  });

  test("is said, and keeps the name being changed", async () => {
    const database = await databaseWith();
    breakOutbox(database);
    await openParticipants(database);

    await rowOf("Chloé").get('[data-test="rename"]').trigger("click");
    const field = await vi.waitFor(() => screen().get<HTMLInputElement>('[data-test="participant-name"]'));
    await field.setValue("Clo");
    await screen().get("form#participant-name").trigger("submit");

    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.errors.unexpected);
    });
    expect(screen().get<HTMLInputElement>('[data-test="participant-name"]').element.value).toBe("Clo");
  });

  test("is said when a participant is archived", async () => {
    const database = await databaseWith();
    breakOutbox(database);
    await openParticipants(database);

    (await menuItem("Chloé", enUS.participants.archive)).click();

    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.errors.unexpected);
    });
  });
});

/** The labels of the actions that the menu of a participant offers. */
async function actionsOn(name: string): Promise<string[]> {
  return (await menuOf(name)).map((item) => item.textContent.trim());
}

describe("being a participant or none", () => {
  test("stops being a participant once confirmed, online, and shows the member apart", async () => {
    const database = await databaseWith();
    let unlinked = 0;
    serveMemberProfiles([{ ...ANA_PROFILE, participantId: null }]);
    server.use(
      http.delete(`${GROUP_URL}/members/me/participant`, () => {
        unlinked += 1;
        server.use(http.get(`${GROUP_URL}/changes`, () => HttpResponse.json(changesPage(2, [ANA_UNLINKED]))));

        return new HttpResponse(null, { status: 204 });
      }),
    );
    await openParticipants(database);

    (await menuItem("Ana", enUS.participants.unlink)).click();
    await confirmDialog();

    await vi.waitFor(() => {
      expect(screen().get('[data-test="other-member"]').text()).toContain(`Ana Lima${enUS.participant.meHint}`);
    });
    expect(unlinked).toBe(1);
    expect(rowOf("Ana").text()).not.toContain(enUS.participant.meHint);
    expect(screen().get('[data-test="other-member"]').text()).toContain(enUS.participants.owner);
    expect(screen().find('[data-test="remove-member"]').exists()).toBe(false);
  });

  test("becomes a participant without an account, online", async () => {
    const database = await databaseWith(OWNED, [], [ANA, BEN, CHLOE, DAN], ANA_WITHOUT_PARTICIPANT);
    const bodies: unknown[] = [];
    server.use(
      http.put(`${GROUP_URL}/members/me/participant`, async ({ request }) => {
        bodies.push(await request.json());

        return new HttpResponse(null, { status: 204 });
      }),
    );
    await openParticipants(database);

    (await menuItem("Chloé", enUS.participants.link)).click();

    await vi.waitFor(() => {
      expect(bodies).toEqual([{ participantId: CHLOE.id }]);
    });
  });

  test.each([
    ["an archived participant", "Dan"],
    ["one that has an account", "Ben"],
  ])("does not offer to become %s", async (_case, name) => {
    await openParticipants(await databaseWith(OWNED, [], [ANA, BEN, CHLOE, DAN], ANA_WITHOUT_PARTICIPANT));

    expect(await actionsOn(name)).not.toContain(enUS.participants.link);
  });

  test("offers a member who is a participant to become no other one", async () => {
    await openParticipants(await databaseWith());

    expect(await actionsOn("Chloé")).not.toContain(enUS.participants.link);
  });

  test("the owner removes a member who is none of the participants", async () => {
    const memberships: Membership[] = [
      { userId: ANA_USER, participantId: ANA.id, role: "owner" },
      { userId: CHLOE_USER, participantId: null, role: "member" },
    ];
    const database = await databaseWith(OWNED, [], undefined, memberships);
    const removals: string[] = [];
    serveMemberProfiles([ANA_PROFILE, { ...CHLOE_PROFILE, participantId: null }]);
    server.use(
      http.delete(`${GROUP_URL}/members/:userId`, ({ params }) => {
        removals.push(String(params["userId"]));

        return new HttpResponse(null, { status: 204 });
      }),
    );
    await openParticipants(database);
    await vi.waitFor(() => {
      expect(screen().get('[data-test="other-member"]').text()).toContain("Chloé Petit");
    });

    await screen().get('[data-test="remove-member"]').trigger("click");
    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.participants.removeMemberDescription);
    });
    await confirmDialog();

    await vi.waitFor(() => {
      expect(removals).toEqual([CHLOE_USER]);
    });
  });
});

describe("actions of the owner", () => {
  const MEMBER_VIEW: Group = { ...OWNED, userId: BEN_USER, role: "member", participantId: BEN.id };

  test("the owner removes an account from the group, online", async () => {
    const database = await databaseWith();
    const removals: string[] = [];
    server.use(
      http.delete(`${GROUP_URL}/members/:userId`, ({ params }) => {
        removals.push(String(params["userId"]));

        return new HttpResponse(null, { status: 204 });
      }),
    );
    await openParticipants(database);

    (await menuItem("Ben", enUS.participants.removeAccount)).click();
    await confirmDialog();

    await vi.waitFor(() => {
      expect(removals).toEqual([BEN_USER]);
    });
  });

  test("the owner regenerates the invitation link, online", async () => {
    const database = await databaseWith();
    let regenerations = 0;
    server.use(
      http.post(`${GROUP_URL}/invitation/regenerate`, () => {
        regenerations += 1;

        return HttpResponse.json({ token: "fresh" });
      }),
    );
    await openInvite(database);

    await screen().get('[data-test="regenerate-invitation"]').trigger("click");
    await confirmDialog();

    await vi.waitFor(() => {
      expect(regenerations).toBe(1);
    });
  });

  test("a member neither regenerates the link nor removes an account", async () => {
    await openParticipants(await databaseWith(MEMBER_VIEW));

    expect(rowOf("Ana").find('[data-test="participant-actions"]').exists()).toBe(false);
    expect(await actionsOn("Ben")).toEqual([enUS.participants.unlink]);
  });
});

describe("the two lists of the screen", () => {
  test("has neither title nor separator when every member is a participant", async () => {
    await openParticipants(await databaseWith());

    expect(screen().find('[data-test="participants-title"]').exists()).toBe(false);
    expect(screen().find('[data-test="members-separator"]').exists()).toBe(false);
  });

  test("titles the participants and separates them from the other members", async () => {
    await openParticipants(await databaseWith(OWNED, [], [ANA, BEN, CHLOE, DAN], ANA_WITHOUT_PARTICIPANT));

    expect(screen().get('[data-test="participants-title"]').text()).toBe(enUS.group.sectionNames.participants);
    expect(screen().find('[data-test="members-separator"]').exists()).toBe(true);
  });
});

describe("unlinking another member", () => {
  test("lets the owner unlink an account once confirmed, without removing it", async () => {
    const database = await databaseWith();
    const unlinked: string[] = [];
    serveMemberProfiles([ANA_PROFILE, BEN_PROFILE]);
    server.use(
      http.delete(`${GROUP_URL}/members/:userId/participant`, ({ params }) => {
        unlinked.push(String(params["userId"]));

        return new HttpResponse(null, { status: 204 });
      }),
    );
    await openParticipants(database);

    (await menuItem("Ben", enUS.participants.unlinkAccount)).click();
    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.participants.unlinkAccountDescription);
    });
    expect(unlinked).toEqual([]);
    await confirmDialog();

    await vi.waitFor(() => {
      expect(unlinked).toEqual([BEN_USER]);
    });
  });
});

describe("inviting to a group", () => {
  const MEMBER_VIEW: Group = { ...OWNED, userId: BEN_USER, role: "member", participantId: BEN.id };

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();

    for (const member of stubbed.splice(0)) {
      Reflect.deleteProperty(navigator, member);
    }
  });

  test("the Invite button of the header opens the link and its QR code, apart from the participants", async () => {
    const wrapper = await openParticipants(await databaseWith(), WIDTHS.large);
    expect(screen().find('[data-test="invitation-link"]').exists()).toBe(false);

    await wrapper.get('[data-test="invite"]').trigger("click");

    await vi.waitFor(() => {
      expect(screen().find('[data-test="invitation-link"]').exists()).toBe(true);
    });
    expect(wrapper.vm.$router.currentRoute.value.query).toEqual({ dialog: "invite" });
    expect(screen().find('[data-test="participant"]').exists()).toBe(true);
  });

  test("on a phone, whose header hides its actions there, the participants open the invitation and stay under it", async () => {
    const wrapper = await openParticipants(await databaseWith());
    const router = wrapper.vm.$router;

    await screen().get('[data-test="invite-from-participants"]').trigger("click");

    await vi.waitFor(() => {
      expect(screen().find('[data-test="invitation-link"]').exists()).toBe(true);
    });
    expect(router.currentRoute.value.query).toEqual({ dialog: "invite" });

    router.back();

    await vi.waitFor(() => {
      expect(screen().find('[data-test="invitation-link"]').exists()).toBe(false);
    });
    expect(screen().find('[data-test="participant"]').exists()).toBe(true);
  });

  test("every member reads the link and its QR code, and does not regenerate it", async () => {
    await openInvite(await databaseWith(MEMBER_VIEW));

    const link = screen().get<HTMLInputElement>('[data-test="invitation-link"]').element.value;

    expect(link).toBe(`${window.location.origin}/join/${OWNED.invitationToken}`);
    expect(screen().find('[data-test="invitation-qr"] path').attributes("d")).not.toBe("");
    expect(screen().find('[data-test="regenerate-invitation"]').exists()).toBe(false);
    expect(screen().find('[data-test="participant"]').exists()).toBe(false);
  });

  test("names the button that copies the link by what it shows, before and after the copy", async () => {
    // The test environment has no command that copies, on which the button falls back.
    Object.defineProperty(document, "execCommand", { configurable: true, value: vi.fn() });
    onTestFinished(() => {
      Reflect.deleteProperty(document, "execCommand");
    });
    await openInvite(await databaseWith());
    const button = screen().get('[data-test="copy-invitation"]');
    expect(button.attributes("aria-label")).toBe(enUS.invitation.copyLink);

    await button.trigger("click");

    await vi.waitFor(() => {
      expect(button.text()).toBe(enUS.invitation.copied);
    });
    expect(button.attributes("aria-label")).toBeUndefined();
  });

  test("copies the QR code as an image", async () => {
    stubCanvas();
    const written: unknown[] = [];
    stubImageClipboard(async (items) => {
      written.push(...items);
    });
    await openInvite(await databaseWith());

    await screen().get('[data-test="copy-qr"]').trigger("click");
    await flushPromises();

    expect(written).toEqual([{ data: { "image/png": expect.any(Promise) } }]);
  });

  test("says that the QR code could not be copied", async () => {
    stubCanvas();
    stubImageClipboard(() => Promise.reject(new Error("Refused.")));
    await openInvite(await databaseWith());

    await screen().get('[data-test="copy-qr"]').trigger("click");

    expect(toastText(await untilToastOf("error"), "title")).toBe(enUS.invitation.copyQrFailed);
  });

  test("says that the QR code could not be shared", async () => {
    stubCanvas();
    stubNavigator("canShare", () => true);
    stubNavigator("share", () => Promise.reject(new Error("Refused.")));
    await openInvite(await databaseWith());

    await screen().get('[data-test="share-qr"]').trigger("click");

    expect(toastText(await untilToastOf("error"), "title")).toBe(enUS.invitation.shareQrFailed);
  });

  test("shares the QR code as an image file", async () => {
    stubCanvas();
    const shared: ShareData[] = [];
    stubNavigator("canShare", () => true);
    stubNavigator("share", async (data: ShareData) => {
      shared.push(data);
    });
    await openInvite(await databaseWith());

    await screen().get('[data-test="share-qr"]').trigger("click");
    await flushPromises();

    expect(shared[0]?.files?.map(({ type }) => type)).toEqual(["image/png"]);
  });

  test("offers neither to copy nor to share the QR code where the browser cannot", async () => {
    await openInvite(await databaseWith());

    expect(screen().find('[data-test="copy-qr"]').exists()).toBe(false);
    expect(screen().find('[data-test="share-qr"]').exists()).toBe(false);
  });
});
