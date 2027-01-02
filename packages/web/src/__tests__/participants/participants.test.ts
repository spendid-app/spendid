import type { Change, Group, MemberProfile, Membership, Participant } from "@spendid/client";
import { flushPromises, type DOMWrapper, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, test, vi } from "vitest";
import enUS from "../../locales/en-US.json";
import type { LocalDatabase } from "../../sync/database";
import { readGroupView } from "../../sync/projection";
import { errorResponse, useMockedApi } from "../support/api";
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
} from "../support/expenses";
import {
  mountShellAt,
  setWindowWidth,
  untilGroupShown,
  untilReadsEnd,
  useCleanBrowser,
  WIDTHS,
} from "../support/shell";
import { applied, changesPage, entryIdOf, rejected } from "../support/sync";
import {
  announcerOf,
  closeToast,
  toastElements,
  toastText,
  toastTexts,
  untilOnlyToastIs,
  untilToastOf,
} from "../support/toasts";
import { comeBackToWindow } from "../support/browser";
import { synchronizeCopy } from "../support/localDatabase";
import { confirmDialog, itemLabelled, openMenu, screen } from "../support/screen";
import { serveMutations, TRIP, TRIP_URL, tripDatabase, type TripContent } from "../support/trip";

const server = useMockedApi();
useCleanBrowser();

const PARTICIPANTS_PATH = `/groups/${TRIP.id}/participants`;
const INVITE_PATH = `/groups/${TRIP.id}/expenses?dialog=invite`;

/** Chloé paid nothing and owes nothing: only Ana and Ben share this expense. */
const ANA_AND_BEN = expenseOf(1, {
  shares: [
    { participantId: ANA.id, shareMinor: 4500 },
    { participantId: BEN.id, shareMinor: 4500 },
  ],
});

/** A local copy of the group with four participants, Dan archived, and an expense of Ana and Ben, unless told otherwise. */
async function databaseWith(content: TripContent = {}): Promise<LocalDatabase> {
  return await tripDatabase(server, {
    expenses: [ANA_AND_BEN],
    participants: [ANA, BEN, CHLOE, DAN],
    ...content,
  });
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
    groupId: TRIP.id,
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

/** The log entry of Chloé once another member renames that participant. */
const CHLOE_RENAMED: Change = {
  seq: 2,
  entryId: entryIdOf(2),
  entity: "participant",
  entityId: CHLOE.id,
  op: "upsert",
  rev: 2,
  data: { ...CHLOE, name: "Zoé", rev: 2 },
  summary: {},
  actorUserId: BEN_USER,
  at: "2026-12-01T10:00:00.000Z",
};

/** Answers the reads of the member accounts of the group with these. */
function serveMemberProfiles(profiles: MemberProfile[]): void {
  server.use(http.get(`${TRIP_URL}/members`, () => HttpResponse.json(profiles)));
}

/** What a linked participant tells of the account behind it. */
function linkedTo(name: string): string {
  return enUS.participants.linkedTo.replace("{name}", name);
}

/**
 * Opens the participants of the group.
 *
 * The synchronization of the opening is over by then: it would send a change written meanwhile, which the mocked server
 * never lists among its changes, so the next synchronization would send it again.
 */
async function openParticipants(database: LocalDatabase, width: number = WIDTHS.phone): Promise<VueWrapper> {
  setWindowWidth(width);
  const { wrapper } = await mountShellAt(PARTICIPANTS_PATH, undefined, database);
  await untilGroupShown(wrapper);
  await vi.waitFor(() => {
    expect(screen().find('[data-test="participant"]').exists()).toBe(true);
  });
  await untilReadsEnd(wrapper);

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

/** The copy command of the document, which the test environment lacks, until the end of the test. */
function stubCopyCommand(command: () => boolean): void {
  Object.defineProperty(document, "execCommand", { value: command, configurable: true });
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
  return await openMenu(rowOf(name).get('[data-test="participant-actions"]'));
}

async function menuItem(name: string, label: string): Promise<HTMLElement> {
  return itemLabelled(await menuOf(name), label);
}

async function addParticipant(name: string): Promise<void> {
  await screen().get<HTMLInputElement>('[data-test="new-participant-name"]').setValue(name);
  await screen().get('[data-test="add-participant"]').trigger("submit");
  await flushPromises();
}

async function namesIn(database: LocalDatabase): Promise<string[]> {
  const view = await readGroupView(database, TRIP.id);

  return view?.participants.map(({ name }) => name).toSorted() ?? [];
}

describe("participants of a group", () => {
  test("tell who is linked to an account, who owns the group and which one is me", async () => {
    await openParticipants(await databaseWith());

    const { owner, linked, archived } = enUS.participants;
    expect(rowOf("Ana").text()).toContain(enUS.participant.meHint);
    expect(rowOf("Ana").text()).toContain(owner);
    expect(rowOf("Ana").text()).toContain(linked);
    expect(rowOf("Ben").text()).toContain(linked);
    expect(rowOf("Ben").text()).not.toContain(owner);
    expect(rowOf("Chloé").find('[data-test="participant-account"]').exists()).toBe(false);
    expect(rowOf("Dan").text()).toContain(archived);
  });

  test("shows the name and the photo of the account linked to a participant", async () => {
    const database = await databaseWith();
    serveMemberProfiles([{ ...ANA_PROFILE, avatarUrl: ANA_PHOTO }, BEN_PROFILE]);
    await openParticipants(database);

    await vi.waitFor(() => {
      expect(rowOf("Ana").text()).toContain(linkedTo("Ana Lima"));
    });
    expect(rowOf("Ana").get('[data-test="member-avatar"]').attributes("src")).toBe(ANA_PHOTO);
    expect(rowOf("Ben").text()).toContain(linkedTo("Benjamin Roux"));
    expect(rowOf("Ben").find("img").exists()).toBe(false);
    expect(rowOf("Chloé").find('[data-test="member-avatar"]').exists()).toBe(false);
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
    await router.push(`/groups/${TRIP.id}/expenses`);
    await router.push(PARTICIPANTS_PATH);

    await vi.waitFor(() => {
      expect(rowOf("Ana").text()).toContain(linkedTo("Ana Renamed"));
    });
  });

  test("shows the participants without the server, and no failure", async () => {
    const database = await databaseWith();
    server.use(http.get(`${TRIP_URL}/members`, () => HttpResponse.error()));
    await openParticipants(database);
    await flushPromises();

    expect(rowOf("Ben").text()).toContain(enUS.participants.linked);
    expect(toastTexts()).toEqual([]);
  });

  test("takes away a photo that cannot be loaded, and loads it again once the accounts are read again", async () => {
    const database = await databaseWith();
    serveMemberProfiles([{ ...ANA_PROFILE, avatarUrl: ANA_PHOTO }]);
    await openParticipants(database);
    const photo = await vi.waitFor(() => rowOf("Ana").get('img[data-test="member-avatar"]'));

    await photo.trigger("error");

    expect(rowOf("Ana").find("img").exists()).toBe(false);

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

  test("reports no failure when the accounts of a deleted group are refused, which the synchronization handles", async () => {
    const database = await databaseWith();
    let reads = 0;
    server.use(
      http.get(`${TRIP_URL}/members`, () => {
        reads += 1;

        return errorResponse(410, "group_deleted");
      }),
    );
    await openParticipants(database);
    await vi.waitFor(() => {
      expect(reads).toBe(1);
    });
    await flushPromises();

    expect(toastTexts()).toEqual([]);
  });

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
    await database.memberships.delete([TRIP.id, CHLOE_USER]);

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
      http.get(`${TRIP_URL}/members`, () => {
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
    const sent = serveMutations(server, (mutation) => applied(mutation.mutationId, 1, 2));
    await openParticipants(database);

    await addParticipant("Eve");

    expect(await namesIn(database)).toContain("Eve");
    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ type: "participant.upsert", name: "Eve" }]);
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
    serveMutations(server, (mutation) => applied(mutation.mutationId, 1, 2));
    await openParticipants(database);

    await addParticipant("Dan");

    expect(await namesIn(database)).toEqual(["Ana", "Ben", "Chloé", "Dan", "Dan"]);
  });

  test("renames a participant, refusing a name taken by another one", async () => {
    const database = await databaseWith();
    serveMutations(server, (mutation) => applied(mutation.mutationId, 2, 2));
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

  test("keeps the name another member gave a participant while its editor was open, when the user typed none", async () => {
    const database = await databaseWith();
    const sent = serveMutations(server);
    await openParticipants(database);
    await rowOf("Chloé").get('[data-test="rename"]').trigger("click");

    server.use(http.get(`${TRIP_URL}/changes`, () => HttpResponse.json(changesPage(2, [CHLOE_RENAMED]))));
    await synchronizeCopy(database, TRIP.id);
    await vi.waitFor(() => {
      expect(screen().get('[data-test="participant-name"]').attributes("aria-label")).toBe(
        enUS.participants.renameNamed.replace("{name}", "Zoé"),
      );
    });
    await screen().get("form#participant-name").trigger("submit");

    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ type: "participant.upsert", entityId: CHLOE.id, name: "Zoé", baseRev: 2 }]);
    });
  });
});

describe("archiving and deleting a participant", () => {
  test("refuses to delete a participant used by an expense, and archives it instead", async () => {
    const database = await databaseWith({ expenses: [expenseOf(1)] });
    const sent = serveMutations(server, (mutation) => applied(mutation.mutationId, 2, 2));
    await openParticipants(database);

    const items = await menuOf("Chloé");
    expect(itemLabelled(items, enUS.participants.delete).getAttribute("aria-disabled")).toBe("true");
    itemLabelled(items, enUS.participants.archive).click();

    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ type: "participant.upsert", entityId: CHLOE.id, archived: true }]);
    });
  });

  test("deletes a participant that nothing uses, once confirmed", async () => {
    const database = await databaseWith();
    const sent = serveMutations(server, (mutation) => applied(mutation.mutationId, null, 2));
    await openParticipants(database);

    (await menuItem("Chloé", enUS.participants.delete)).click();
    await confirmDialog();

    expect(await namesIn(database)).toEqual(["Ana", "Ben", "Dan"]);
    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ type: "participant.delete", entityId: CHLOE.id, baseRev: 1 }]);
    });
  });

  test("offers neither to archive nor to delete a participant linked to an account", async () => {
    await openParticipants(await databaseWith());

    const actions = await actionsOn("Ben");

    expect(actions).toContain(enUS.participants.removeAccount);
    /* The text of an item goes on with its hint, such as why it is disabled. */
    for (const label of [enUS.participants.archive, enUS.participants.delete]) {
      expect(actions.filter((action) => action.startsWith(label))).toEqual([]);
    }
  });

  test("shows the refusal of the server when an expense came to use the deleted participant", async () => {
    const database = await databaseWith();
    serveMutations(server, (mutation) => rejected(mutation.mutationId, "participant_in_use"));
    await openParticipants(database);

    (await menuItem("Chloé", enUS.participants.delete)).click();
    await confirmDialog();

    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.errors.codes.participantInUse);
    });
  });

  test("reactivates an archived participant whose name is free", async () => {
    const database = await databaseWith();
    const sent = serveMutations(server, (mutation) => applied(mutation.mutationId, 2, 2));
    await openParticipants(database);

    (await menuItem("Dan", enUS.participants.reactivate)).click();
    await flushPromises();

    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ type: "participant.upsert", entityId: DAN.id, archived: false }]);
    });
  });

  test("asks for another name to reactivate a participant whose name is taken", async () => {
    const danAgain: Participant = { ...CHLOE, name: "dan" };
    const database = await databaseWith({ participants: [ANA, BEN, danAgain, DAN] });
    const sent = serveMutations(server, (mutation) => applied(mutation.mutationId, 2, 2));
    await openParticipants(database);

    (await menuItem("Dan", enUS.participants.reactivate)).click();
    const field = await vi.waitFor(() => screen().get<HTMLInputElement>('[data-test="participant-name"]'));

    expect(screen().text()).toContain(enUS.participants.reactivateDescription.replace("{name}", "Dan"));
    expect(sent).toEqual([]);

    await screen().get("form#participant-name").trigger("submit");
    await flushPromises();

    expect(screen().text()).toContain(enUS.participants.errors.nameTaken.replace("{name}", "Dan"));

    await field.setValue("Daniel");
    await screen().get("form#participant-name").trigger("submit");
    await flushPromises();

    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ type: "participant.upsert", entityId: DAN.id, name: "Daniel", archived: false }]);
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
      http.delete(`${TRIP_URL}/members/me/participant`, () => {
        unlinked += 1;
        server.use(http.get(`${TRIP_URL}/changes`, () => HttpResponse.json(changesPage(2, [ANA_UNLINKED]))));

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
    const database = await databaseWith({ expenses: [], memberships: ANA_WITHOUT_PARTICIPANT });
    const bodies: unknown[] = [];
    server.use(
      http.put(`${TRIP_URL}/members/me/participant`, async ({ request }) => {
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
    await openParticipants(await databaseWith({ expenses: [], memberships: ANA_WITHOUT_PARTICIPANT }));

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
    const database = await databaseWith({ expenses: [], memberships });
    const removals: string[] = [];
    serveMemberProfiles([ANA_PROFILE, { ...CHLOE_PROFILE, participantId: null }]);
    server.use(
      http.delete(`${TRIP_URL}/members/:userId`, ({ params }) => {
        removals.push(String(params["userId"]));

        return new HttpResponse(null, { status: 204 });
      }),
    );
    await openParticipants(database);
    await vi.waitFor(() => {
      expect(screen().get('[data-test="other-member"]').text()).toContain("Chloé Petit");
    });

    await screen().get('[data-test="remove-member"]').trigger("click");
    expect(removals).toEqual([]);
    await confirmDialog();

    await vi.waitFor(() => {
      expect(removals).toEqual([CHLOE_USER]);
    });
  });
});

/** Presses Escape where the focus is, as a keyboard does. */
function pressEscape(): void {
  document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
}

async function untilNoToast(): Promise<void> {
  await vi.waitFor(() => {
    expect(toastTexts()).toEqual([]);
  });
}

/** Asks for a new invitation link in the open dialog, from a server that cannot be reached. */
async function failToRegenerate(): Promise<void> {
  await screen().get('[data-test="regenerate-invitation"]').trigger("click");
  await confirmDialog();
  await untilOnlyToastIs(enUS.errors.unreachable);
}

describe("actions of the owner", () => {
  const MEMBER_VIEW: Group = { ...TRIP, userId: BEN_USER, role: "member", participantId: BEN.id };

  test("the owner removes an account from the group, online", async () => {
    const database = await databaseWith();
    const removals: string[] = [];
    server.use(
      http.delete(`${TRIP_URL}/members/:userId`, ({ params }) => {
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
      http.post(`${TRIP_URL}/invitation/regenerate`, () => {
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

  test("a failed regeneration is told over the dialog, which closing the message leaves open", async () => {
    server.use(http.post(`${TRIP_URL}/invitation/regenerate`, () => HttpResponse.error()));
    await openInvite(await databaseWith());

    const announcer = announcerOf("assertive");
    expect(announcer.textContent).toBe("");

    await failToRegenerate();
    expect(announcer.isConnected).toBe(true);
    expect(announcer.textContent).toBe(enUS.errors.unreachable);
    expect(announcer.closest('[aria-hidden="true"]')).toBeNull();
    const [toast] = toastElements();
    toast?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }));
    closeToast(toast);
    await untilNoToast();
    expect(screen().find('[data-test="regenerate-invitation"]').exists()).toBe(true);

    await failToRegenerate();
    pressEscape();
    await untilNoToast();
    expect(screen().find('[data-test="regenerate-invitation"]').exists()).toBe(true);

    pressEscape();
    await vi.waitFor(() => {
      expect(screen().find('[data-test="regenerate-invitation"]').exists()).toBe(false);
    });
  });

  test("a new attempt takes away the message of the failed one", async () => {
    server.use(http.post(`${TRIP_URL}/invitation/regenerate`, () => HttpResponse.error()));
    await openInvite(await databaseWith());
    await failToRegenerate();
    const answer = Promise.withResolvers<void>();
    server.use(
      http.post(`${TRIP_URL}/invitation/regenerate`, async () => {
        await answer.promise;

        return HttpResponse.error();
      }),
    );

    await screen().get('[data-test="regenerate-invitation"]').trigger("click");
    await confirmDialog();
    await untilNoToast();

    answer.resolve();
    await untilOnlyToastIs(enUS.errors.unreachable);
  });

  test("a member removes no account, and unlinks none but their own", async () => {
    await openParticipants(await databaseWith({ group: MEMBER_VIEW }));

    expect(rowOf("Ana").find('[data-test="participant-actions"]').exists()).toBe(false);

    const actions = await actionsOn("Ben");
    expect(actions).toContain(enUS.participants.unlink);
    expect(actions).not.toContain(enUS.participants.unlinkAccount);
    expect(actions).not.toContain(enUS.participants.removeAccount);
  });
});

describe("unlinking another member", () => {
  test("lets the owner unlink an account once confirmed, without removing it", async () => {
    const database = await databaseWith();
    const unlinked: string[] = [];
    serveMemberProfiles([ANA_PROFILE, BEN_PROFILE]);
    server.use(
      http.delete(`${TRIP_URL}/members/:userId/participant`, ({ params }) => {
        unlinked.push(String(params["userId"]));

        return new HttpResponse(null, { status: 204 });
      }),
    );
    await openParticipants(database);

    (await menuItem("Ben", enUS.participants.unlinkAccount)).click();
    expect(unlinked).toEqual([]);
    await confirmDialog();

    await vi.waitFor(() => {
      expect(unlinked).toEqual([BEN_USER]);
    });
  });
});

describe("inviting to a group", () => {
  const MEMBER_VIEW: Group = { ...TRIP, userId: BEN_USER, role: "member", participantId: BEN.id };

  afterEach(() => {
    vi.unstubAllGlobals();

    for (const member of stubbed.splice(0)) {
      Reflect.deleteProperty(navigator, member);
    }

    Reflect.deleteProperty(document, "execCommand");
  });

  test("the Invite button of the header opens the link", async () => {
    const wrapper = await openParticipants(await databaseWith(), WIDTHS.large);
    expect(screen().find('[data-test="invitation-link"]').exists()).toBe(false);

    await wrapper.get('[data-test="invite"]').trigger("click");

    await vi.waitFor(() => {
      expect(screen().find('[data-test="invitation-link"]').exists()).toBe(true);
    });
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
    await openInvite(await databaseWith({ group: MEMBER_VIEW }));

    const link = screen().get<HTMLInputElement>('[data-test="invitation-link"]').element.value;

    expect(link).toBe(`${window.location.origin}/join/${TRIP.invitationToken}`);
    expect(screen().find('[data-test="invitation-qr"] path').attributes("d")).not.toBe("");
    expect(screen().find('[data-test="regenerate-invitation"]').exists()).toBe(false);
    expect(screen().find('[data-test="participant"]').exists()).toBe(false);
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

  test("copies the link from its field where the page has no clipboard", async () => {
    const selected: string[] = [];
    stubCopyCommand(() => {
      const { activeElement } = document;

      if (activeElement instanceof HTMLInputElement) {
        selected.push(activeElement.value);
      }

      return true;
    });
    await openInvite(await databaseWith());

    await screen().get('[data-test="copy-invitation"]').trigger("click");
    await flushPromises();

    expect(selected).toEqual([screen().get<HTMLInputElement>('[data-test="invitation-link"]').element.value]);
    expect(screen().get('[data-test="copy-invitation"]').text()).toBe(enUS.invitation.copied);
  });

  test.each([
    ["over plain HTTP", false, enUS.invitation.copyByHandOverHttp],
    ["on a secure page", true, enUS.invitation.copyByHand],
  ])("tells to copy the link by hand when the browser refuses it %s", async (_page, secure, help) => {
    vi.stubGlobal("isSecureContext", secure);
    stubCopyCommand(() => false);
    await openInvite(await databaseWith());

    await screen().get('[data-test="copy-invitation"]').trigger("click");

    const toast = await untilToastOf("error");
    expect(toastText(toast, "title")).toBe(enUS.invitation.copyLinkFailed);
    expect(toastText(toast, "description")).toBe(help);
    expect(screen().get('[data-test="copy-invitation"]').text()).toBe(enUS.invitation.copy);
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
