import type { Expense, Group, Mutation, MutationResult, Participant } from "@spendid/client";
import { DOMWrapper, flushPromises, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import enUS from "../../locales/en-US.json";
import type { LocalDatabase } from "../../sync/database";
import { readGroupView } from "../../sync/projection";
import { synchronizeGroup } from "../../sync/synchronize";
import { API_URL, useMockedApi } from "../support/api";
import { ANA, BEN, BEN_USER, CHLOE, DAN, expenseOf, tripEntities, tripIn } from "../support/expenses";
import { emptyLocalDatabase } from "../support/localDatabase";
import {
  mountShellAt,
  setWindowWidth,
  shellHandlers,
  untilGroupShown,
  useCleanBrowser,
  WIDTHS,
} from "../support/shell";
import { applied, batchOf, changesPage, rejected, snapshotPage } from "../support/sync";

const server = useMockedApi();
useCleanBrowser();

const OWNED = tripIn("EUR");
const GROUP_URL = `${API_URL}/groups/${OWNED.id}`;
const PARTICIPANTS_PATH = `/groups/${OWNED.id}/expenses?panel=participants`;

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
): Promise<LocalDatabase> {
  const database = emptyLocalDatabase();
  server.use(
    http.get(`${GROUP_URL}/snapshot`, () =>
      HttpResponse.json(snapshotPage(group, 1, tripEntities(expenses, participants))),
    ),
    http.get(`${GROUP_URL}/changes`, () => HttpResponse.json(changesPage(1))),
    ...shellHandlers(),
  );
  await synchronizeGroup({ database, groupId: group.id, report: () => undefined });

  return database;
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

/** The whole document: dialogs and menus are drawn outside of the mounted application. */
function screen(): DOMWrapper<HTMLElement> {
  return new DOMWrapper(document.body);
}

function rowOf(name: string): DOMWrapper<Element> {
  const row = screen()
    .findAll('[data-test="participant"]')
    .find((candidate) => candidate.text().startsWith(name));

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
    ["a narrow window, in a dialog", WIDTHS.phone],
    ["a large window, in the panel", WIDTHS.large],
  ])("tell on %s who is linked to an account, who owns the group and which one is me", async (_case, width) => {
    await openParticipants(await databaseWith(), width);

    const { status } = enUS.participants;
    expect(rowOf("Ana").text()).toContain(enUS.participant.meHint);
    expect(rowOf("Ana").get('[data-test="participant-status"]').text()).toBe(`${status.owner} · ${status.linked}`);
    expect(rowOf("Ben").get('[data-test="participant-status"]').text()).toBe(status.linked);
    expect(rowOf("Chloé").get('[data-test="participant-status"]').text()).toBe(status.noAccount);
    expect(rowOf("Dan").get('[data-test="participant-status"]').text()).toBe(
      `${status.noAccount} · ${status.archived}`,
    );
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

    expect(labels).toEqual([enUS.participants.removeAccount]);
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

    expect(screen().text()).toContain(enUS.participants.reactivateTitle);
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

describe("actions of the owner", () => {
  const MEMBER_VIEW: Group = { ...OWNED, role: "member", participantId: BEN.id };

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
    await openParticipants(database);

    await screen().get('[data-test="regenerate-invitation"]').trigger("click");
    await confirmDialog();

    await vi.waitFor(() => {
      expect(regenerations).toBe(1);
    });
  });

  test("a member neither regenerates the link nor removes an account", async () => {
    await openParticipants(await databaseWith(MEMBER_VIEW));

    expect(screen().find('[data-test="regenerate-invitation"]').exists()).toBe(false);
    expect(rowOf("Ana").find('[data-test="participant-actions"]').exists()).toBe(false);
    expect(rowOf("Ben").find('[data-test="participant-actions"]').exists()).toBe(false);
  });

  test("every member reads the invitation link and its QR code", async () => {
    await openParticipants(await databaseWith(MEMBER_VIEW));

    const link = screen().get<HTMLInputElement>('[data-test="invitation-link"]').element.value;

    expect(link).toBe(`${window.location.origin}/join/${OWNED.invitationToken}`);
    expect(screen().find('[data-test="invitation-qr"] path').attributes("d")).not.toBe("");
  });
});
