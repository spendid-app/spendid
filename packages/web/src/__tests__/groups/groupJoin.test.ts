import type { GroupPage, InvitationPreview, Participant } from "@spendid/client";
import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse, type HttpHandler, type JsonBodyType } from "msw";
import { afterEach, describe, expect, test, vi } from "vitest";
import indexHtml from "../../../index.html?raw";
import { AUTH_BASE_PATH } from "../../config/api";
import enUS from "../../locales/en-US.json";
import { invitationPath, REDIRECT_QUERY, ROUTE_NAMES } from "../../router/names";
import { API_URL, errorResponse, serverInfo, serverInfoHandler, useMockedApi } from "../support/api";
import {
  ITALY,
  listItem,
  mountShellAt,
  setWindowWidth,
  shellHandlers,
  useCleanBrowser,
  WIDTHS,
} from "../support/shell";

const server = useMockedApi();
useCleanBrowser();
afterEach(() => {
  vi.restoreAllMocks();
});

const TOKEN = "s3cret-invitation_token";
const INVITATION_URL = `${API_URL}/invitations/${TOKEN}`;
const AUTH_URL = new URL(AUTH_BASE_PATH, window.location.origin).href;
const GROUP_PATH = `/groups/${ITALY.id}/expenses`;
const ACCOUNT = { name: "Chloé", email: "chloe@example.org", password: "a long enough password" };

function participant(suffix: string, name: string): Participant {
  return { id: `01900000-0000-7000-8000-0000000001${suffix}`, name, archived: false, linked: false, rev: 1 };
}

const CHLOE = participant("01", "Chloé");
const DAVID = participant("02", "David");

type Answer = () => HttpResponse<JsonBodyType>;

function previewOf(...participants: Participant[]): InvitationPreview {
  return { title: ITALY.title, participants };
}

/** Answers the preview of the invitation; the answer may change between two reads. */
function previewHandler(answer: Answer = () => HttpResponse.json(previewOf(CHLOE, DAVID))): HttpHandler {
  return http.get(INVITATION_URL, answer);
}

/** Answers the requests to join, and records what they receive. */
function joinHandler(answer: Answer, received: unknown[] = []): HttpHandler {
  return http.post(`${INVITATION_URL}/join`, async ({ request }) => {
    received.push(await request.json());

    return answer();
  });
}

/** Answers the list of groups with the group of the invitation, or without any group. */
function groupsHandler(isMember: () => boolean): HttpHandler {
  return http.get(`${API_URL}/groups`, () => {
    const page: GroupPage = {
      items: isMember() ? [listItem({ ...ITALY, invitationToken: TOKEN }, "0")] : [],
      nextCursor: null,
    };

    return HttpResponse.json(page);
  });
}

/** Opens a path, the invitation by default, with the given answers before those of the shell. */
async function openAt(handlers: HttpHandler[], path = invitationPath(TOKEN)): Promise<VueWrapper> {
  setWindowWidth(WIDTHS.normal);
  server.use(
    ...handlers,
    groupsHandler(() => false),
    ...shellHandlers(),
  );

  return (await mountShellAt(path)).wrapper;
}

async function untilShown(wrapper: VueWrapper, selector: string): Promise<void> {
  await vi.waitFor(() => {
    expect(wrapper.find(selector).exists()).toBe(true);
  });
}

async function untilPathIs(wrapper: VueWrapper, path: string): Promise<void> {
  await vi.waitFor(() => {
    expect(wrapper.vm.$router.currentRoute.value.fullPath).toBe(path);
  });
}

async function untilRouteIs(wrapper: VueWrapper, name: string): Promise<void> {
  await vi.waitFor(() => {
    expect(wrapper.vm.$router.currentRoute.value.name).toBe(name);
  });
  await flushPromises();
}

/** The name of each choice, without the initials or the hint shown with it. */
function choiceNames(wrapper: VueWrapper): string[] {
  return wrapper.findAll('[data-test="choice-name"]').map((name) => name.text());
}

async function choose(wrapper: VueWrapper, name: string): Promise<void> {
  const index = choiceNames(wrapper).findIndex((choice) => choice.startsWith(name));
  await wrapper.findAll('[role="radio"]')[index]?.trigger("click");
  await flushPromises();
}

async function fill(wrapper: VueWrapper, fields: Record<string, string>): Promise<void> {
  await Promise.all(
    Object.entries(fields).map(async ([name, value]) => {
      await wrapper.get(`input[name="${name}"]`).setValue(value);
    }),
  );
}

async function submit(wrapper: VueWrapper): Promise<void> {
  await wrapper.get("form").trigger("submit");
  await flushPromises();
}

async function untilAlertIs(wrapper: VueWrapper, message: string): Promise<void> {
  await vi.waitFor(() => {
    expect(wrapper.get('[role="alert"]').text()).toBe(message);
  });
}

describe("invitation", () => {
  test("shows the group and its free participants", async () => {
    const wrapper = await openAt([previewHandler()]);
    await untilShown(wrapper, '[data-test="join-choices"]');

    expect(wrapper.get("h1").text()).toBe(enUS.join.title.replace("{title}", ITALY.title));
    expect(choiceNames(wrapper)).toEqual([
      CHLOE.name,
      DAVID.name,
      enUS.join.someoneElse,
      expect.stringContaining(enUS.join.noParticipant),
    ]);
  });

  test("tells the participants apart from the other choices, whatever their names", async () => {
    const wrapper = await openAt([previewHandler()]);
    await untilShown(wrapper, '[data-test="join-choices"]');

    const groups = wrapper.findAll("fieldset");
    expect(groups.map((group) => group.get('[data-test="choice-group"]').text())).toEqual([
      enUS.join.participants,
      enUS.join.notListed,
    ]);
    expect(groups.map((group) => group.findAll('[role="radio"]').length)).toEqual([2, 2]);
    expect(groups[1]?.text()).toContain(enUS.join.someoneElseHint);
  });

  test("joins as the participant chosen, then opens the group", async () => {
    let joined = false;
    const received: unknown[] = [];
    const wrapper = await openAt([
      previewHandler(),
      groupsHandler(() => joined),
      joinHandler(() => {
        joined = true;

        return HttpResponse.json({ ...ITALY, participantId: DAVID.id, invitationToken: TOKEN });
      }, received),
    ]);
    await untilShown(wrapper, '[data-test="join-choices"]');

    await choose(wrapper, DAVID.name);
    await submit(wrapper);

    await untilPathIs(wrapper, GROUP_PATH);
    expect(received).toEqual([{ participantId: DAVID.id }]);
  });

  test("joins as a new participant", async () => {
    const received: unknown[] = [];
    const wrapper = await openAt([previewHandler(), joinHandler(() => HttpResponse.json(ITALY), received)]);
    await untilShown(wrapper, '[data-test="join-choices"]');

    await choose(wrapper, enUS.join.someoneElse);
    await fill(wrapper, { name: "  Zoé " });
    await submit(wrapper);

    await untilPathIs(wrapper, GROUP_PATH);
    expect(received).toEqual([{ newParticipantName: "Zoé" }]);
  });

  test.each([
    ["some participants are free", [CHLOE, DAVID]],
    ["every participant has an account", []],
  ])("joins as none of the participants when %s", async (_case, free) => {
    const received: unknown[] = [];
    const wrapper = await openAt([
      previewHandler(() => HttpResponse.json(previewOf(...free))),
      joinHandler(() => HttpResponse.json({ ...ITALY, participantId: null }), received),
    ]);
    await untilShown(wrapper, '[data-test="join-choices"]');

    await choose(wrapper, enUS.join.noParticipant);
    expect(wrapper.find('input[name="name"]').exists()).toBe(false);
    await submit(wrapper);

    await untilPathIs(wrapper, GROUP_PATH);
    expect(received).toEqual([{ withoutParticipant: true }]);
  });

  test("proposes a new participant when every participant has an account", async () => {
    const received: unknown[] = [];
    const wrapper = await openAt([
      previewHandler(() => HttpResponse.json(previewOf())),
      joinHandler(() => HttpResponse.json(ITALY), received),
    ]);
    await untilShown(wrapper, 'input[name="name"]');

    expect(wrapper.text()).toContain(enUS.join.noneFree);
    await fill(wrapper, { name: "Zoé" });
    await submit(wrapper);

    await untilPathIs(wrapper, GROUP_PATH);
    expect(received).toEqual([{ newParticipantName: "Zoé" }]);
  });

  test("sends nothing without a choice, nor with a name that a free participant has", async () => {
    const received: unknown[] = [];
    const wrapper = await openAt([previewHandler(), joinHandler(() => HttpResponse.json(ITALY), received)]);
    await untilShown(wrapper, '[data-test="join-choices"]');

    await submit(wrapper);
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.join.choiceRequired);
    });

    await choose(wrapper, enUS.join.someoneElse);
    await fill(wrapper, { name: "chloé" });
    await submit(wrapper);
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.participants.errors.nameTaken.replace("{name}", "chloé"));
    });
    expect(received).toEqual([]);
  });

  test("reports a name that a participant with an account has", async () => {
    const wrapper = await openAt([previewHandler(), joinHandler(() => errorResponse(409, "name_taken"))]);
    await untilShown(wrapper, '[data-test="join-choices"]');

    await choose(wrapper, enUS.join.someoneElse);
    await fill(wrapper, { name: "Ana" });
    await submit(wrapper);

    await untilAlertIs(wrapper, enUS.errors.codes.nameTaken);
    expect(wrapper.get<HTMLInputElement>('input[name="name"]').element.value).toBe("Ana");
  });

  test("offers to choose again when someone else took the participant meanwhile", async () => {
    let taken = false;
    const received: unknown[] = [];
    const wrapper = await openAt([
      previewHandler(() => HttpResponse.json(taken ? previewOf(DAVID) : previewOf(CHLOE, DAVID))),
      joinHandler(() => {
        if (taken) {
          return HttpResponse.json(ITALY);
        }

        taken = true;

        return errorResponse(409, "participant_taken");
      }, received),
    ]);
    await untilShown(wrapper, '[data-test="join-choices"]');

    await choose(wrapper, CHLOE.name);
    await submit(wrapper);

    await untilAlertIs(wrapper, enUS.errors.codes.participantTaken);
    await vi.waitFor(() => {
      expect(choiceNames(wrapper)).toEqual([
        DAVID.name,
        enUS.join.someoneElse,
        expect.stringContaining(enUS.join.noParticipant),
      ]);
    });
    expect(wrapper.find('[role="radio"][aria-checked="true"]').exists()).toBe(false);

    await choose(wrapper, DAVID.name);
    await submit(wrapper);

    await untilPathIs(wrapper, GROUP_PATH);
    expect(received).toEqual([{ participantId: CHLOE.id }, { participantId: DAVID.id }]);
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  });

  test("opens the group at once for a member", async () => {
    const wrapper = await openAt([previewHandler(), groupsHandler(() => true)]);

    await untilPathIs(wrapper, GROUP_PATH);
  });

  test("opens the group when the account became a member meanwhile", async () => {
    let isMember = false;
    const wrapper = await openAt([
      previewHandler(),
      groupsHandler(() => isMember),
      joinHandler(() => {
        isMember = true;

        return errorResponse(409, "already_member");
      }),
    ]);
    await untilShown(wrapper, '[data-test="join-choices"]');

    await choose(wrapper, CHLOE.name);
    await submit(wrapper);

    await untilPathIs(wrapper, GROUP_PATH);
  });

  test("explains a link that is invalid or revoked, without the alert of the application", async () => {
    const wrapper = await openAt([previewHandler(() => errorResponse(404, "not_found"))]);
    await untilShown(wrapper, '[data-test="invalid-invitation"]');

    expect(wrapper.get("h1").text()).toBe(enUS.join.invalidTitle);
    expect(wrapper.get('main a[href="/"]').text()).toBe(enUS.states.toOverview);
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  });

  test("explains a link revoked while the user was choosing", async () => {
    let revoked = false;
    const wrapper = await openAt([
      previewHandler(() => (revoked ? errorResponse(404, "not_found") : HttpResponse.json(previewOf(CHLOE)))),
      joinHandler(() => {
        revoked = true;

        return errorResponse(404, "not_found");
      }),
    ]);
    await untilShown(wrapper, '[data-test="join-choices"]');

    await choose(wrapper, CHLOE.name);
    await submit(wrapper);

    await untilShown(wrapper, '[data-test="invalid-invitation"]');
  });

  test("leads back to the overview from an invitation that cannot be read", async () => {
    const wrapper = await openAt([previewHandler(() => HttpResponse.error())]);
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.states.errorTitle);
    });

    expect(wrapper.get("h1").text()).toBe(enUS.states.errorTitle);
    expect(wrapper.get("main").text()).toContain(enUS.states.retry);
    const toOverview = wrapper.get('main a[href="/"]');
    expect(toOverview.text()).toBe(enUS.states.toOverview);
    await toOverview.trigger("click");

    await untilPathIs(wrapper, "/");
  });

  test("reads the invitation again after a failure", async () => {
    let down = true;
    const wrapper = await openAt([
      previewHandler(() => (down ? new HttpResponse(null, { status: 503 }) : HttpResponse.json(previewOf(CHLOE)))),
    ]);
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.states.errorTitle);
    });

    down = false;
    await wrapper
      .findAll("button")
      .find((button) => button.text() === enUS.states.retry)
      ?.trigger("click");

    await untilShown(wrapper, '[data-test="join-choices"]');
  });
});

/** Refuses the reads until an authentication route opened a session, which it records. */
function visitorHandlers(route: string, received: unknown[]): HttpHandler[] {
  let signedIn = false;
  const refuse = (): HttpResponse<JsonBodyType> | undefined =>
    signedIn ? undefined : errorResponse(401, "unauthenticated");

  return [
    http.get(`${API_URL}/users/me`, refuse),
    http.get(`${API_URL}/groups`, refuse),
    http.get(INVITATION_URL, refuse),
    http.post(`${AUTH_URL}${route}`, async ({ request }) => {
      received.push(await request.json());
      signedIn = true;

      return HttpResponse.json({ token: "session" });
    }),
    previewHandler(),
  ];
}

describe("visitor without a session", () => {
  test("signs in, then returns to the invitation", async () => {
    const wrapper = await openAt(visitorHandlers("/sign-in/email", []));
    await untilRouteIs(wrapper, ROUTE_NAMES.signIn);

    expect(wrapper.get('[data-test="invited"]').text()).toBe(enUS.auth.invited);
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    await fill(wrapper, { email: ACCOUNT.email, password: ACCOUNT.password });
    await submit(wrapper);

    await untilPathIs(wrapper, invitationPath(TOKEN));
    await untilShown(wrapper, '[data-test="join-choices"]');
  });

  test("signs up by invitation with the link as the code, then returns to the invitation", async () => {
    const received: unknown[] = [];
    const wrapper = await openAt([
      serverInfoHandler(serverInfo({ registration: "invite" })),
      ...visitorHandlers("/sign-up/email", received),
    ]);
    await untilRouteIs(wrapper, ROUTE_NAMES.signIn);
    await wrapper.get('[data-test="to-sign-up"]').trigger("click");
    await untilRouteIs(wrapper, ROUTE_NAMES.signUp);

    expect(wrapper.find('input[name="registrationCode"]').exists()).toBe(false);
    await fill(wrapper, { ...ACCOUNT, passwordConfirmation: ACCOUNT.password });
    await submit(wrapper);

    await untilPathIs(wrapper, invitationPath(TOKEN));
    await untilShown(wrapper, '[data-test="join-choices"]');
    expect(received).toEqual([{ ...ACCOUNT, locale: "en-US", registrationCode: TOKEN }]);
  });

  test("asks for a code once the server refused the one of the link", async () => {
    const wrapper = await openAt(
      [
        serverInfoHandler(serverInfo({ registration: "invite" })),
        http.post(`${AUTH_URL}/sign-up/email`, () => errorResponse(403, "forbidden")),
      ],
      `/sign-up?${REDIRECT_QUERY}=${invitationPath(TOKEN)}`,
    );

    await fill(wrapper, { ...ACCOUNT, passwordConfirmation: ACCOUNT.password });
    await submit(wrapper);

    await untilShown(wrapper, 'input[name="registrationCode"]');
    expect(wrapper.get<HTMLInputElement>('input[name="registrationCode"]').element.value).toBe("");
  });

  test("keeps the invitation while the address waits for its confirmation", async () => {
    const wrapper = await openAt(
      [http.post(`${AUTH_URL}/sign-up/email`, () => HttpResponse.json({ token: null }))],
      `/sign-up?${REDIRECT_QUERY}=${invitationPath(TOKEN)}`,
    );

    await fill(wrapper, { ...ACCOUNT, passwordConfirmation: ACCOUNT.password });
    await submit(wrapper);

    await vi.waitFor(() => {
      expect(wrapper.get('[data-test="confirm-email"]').text()).toContain(
        enUS.auth.confirmEmailInvited.replace("{email}", ACCOUNT.email),
      );
    });
    expect(wrapper.get('[data-test="to-sign-in"]').attributes("href")).toContain(invitationPath(TOKEN));
  });
});

describe("secrecy of the token", () => {
  test("writes it neither in the console nor in the storage of the browser", async () => {
    const written: unknown[] = [];
    for (const method of ["debug", "log", "info", "warn", "error"] as const) {
      vi.spyOn(console, method).mockImplementation((...values: unknown[]) => {
        written.push(...values.map(String));
      });
    }

    const wrapper = await openAt([previewHandler(), joinHandler(() => errorResponse(500, "internal_error"))]);
    await untilShown(wrapper, '[data-test="join-choices"]');
    await choose(wrapper, CHLOE.name);
    await submit(wrapper);
    await untilAlertIs(wrapper, enUS.errors.codes.internalError);

    expect(written.join("\n")).not.toContain(TOKEN);
    expect(JSON.stringify([localStorage, sessionStorage])).not.toContain(TOKEN);
  });

  test("is not sent as a referrer", () => {
    const page = new DOMParser().parseFromString(indexHtml, "text/html");

    expect(page.querySelector('meta[name="referrer"]')?.getAttribute("content")).toBe("no-referrer");
  });
});
