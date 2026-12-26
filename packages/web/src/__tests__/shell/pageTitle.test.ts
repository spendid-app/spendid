import { http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import enUS from "../../locales/en-US.json";
import { writeChange } from "../../sync/write";
import { useMockedApi } from "../support/api";
import { expenseOf } from "../support/expenses";
import { mountShellAt, setWindowWidth, useCleanBrowser, WIDTHS } from "../support/shell";
import { serveMutations, TRIP, TRIP_URL, tripDatabase } from "../support/trip";

const server = useMockedApi();
useCleanBrowser();

const SECTIONS = enUS.group.sectionNames;
const GROUP_PATH = `/groups/${TRIP.id}`;
const DINNER = expenseOf(1, { title: "Dinner" });

async function untilTitleIs(...parts: string[]): Promise<void> {
  await vi.waitFor(() => {
    expect(document.title).toBe([...parts, enUS.app.name].join(" · "));
  });
}

describe("title of the page", () => {
  test("follows the navigation, and what opens over a page", async () => {
    setWindowWidth(WIDTHS.phone);
    server.use(http.get(`${TRIP_URL}/members`, () => HttpResponse.json([])));
    const { router } = await mountShellAt("/", undefined, await tripDatabase(server, { expenses: [DINNER] }));
    await untilTitleIs(enUS.home.title);

    await router.push(`${GROUP_PATH}/balance`);
    await untilTitleIs(SECTIONS.balance, TRIP.title);

    await router.push(`${GROUP_PATH}/expenses/${DINNER.id}`);
    await untilTitleIs("Dinner", TRIP.title);

    await router.push(`${GROUP_PATH}/expenses/${DINNER.id}/edit`);
    await untilTitleIs("Edit “Dinner”", TRIP.title);

    await router.push(`${GROUP_PATH}/expenses?dialog=invite`);
    await untilTitleIs(enUS.invitation.title, TRIP.title);

    await router.push("/account");
    await untilTitleIs(enUS.account.title);

    await router.push(`${GROUP_PATH}/expenses`);
    await untilTitleIs(SECTIONS.expenses, TRIP.title);

    await router.push("/nowhere");
    await untilTitleIs(enUS.notFound.title);
  });

  test("follows the title of the group", async () => {
    const database = await tripDatabase(server);
    serveMutations(server);
    await mountShellAt(`${GROUP_PATH}/expenses`, undefined, database);
    await untilTitleIs(SECTIONS.expenses, TRIP.title);

    await writeChange(database, TRIP.id, { type: "group.update", title: "Lisbon" });

    await untilTitleIs(SECTIONS.expenses, "Lisbon");
  });
});
