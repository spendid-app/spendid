import type { InvitationPreview } from "@spendid/client";
import { DOMWrapper, flushPromises, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createMemoryHistory } from "vue-router";
import { readInvitationLink } from "../../components/join/invitationLink";
import enUS from "../../locales/en-US.json";
import { createAppRouter } from "../../router";
import { invitationPath, ROUTE_NAMES } from "../../router/names";
import { API_URL, useMockedApi } from "../support/api";
import { ITALY, mountShellAt, setWindowWidth, shellHandlers, useCleanBrowser, WIDTHS } from "../support/shell";

const server = useMockedApi();
useCleanBrowser();
afterEach(() => {
  vi.restoreAllMocks();
});

const TOKEN = "s3cret-invitation_token";
const ORIGIN = window.location.origin;
const LINK = new URL(invitationPath(TOKEN), ORIGIN).href;

const PREVIEW: InvitationPreview = { title: ITALY.title, participants: [] };

/** The document, where the modals are drawn. */
function screen(): DOMWrapper<HTMLElement> {
  return new DOMWrapper(document.body);
}

/** Opens the overview, with the preview of the invitation among the answers of the server. */
async function openOverview(width: number = WIDTHS.normal): Promise<VueWrapper> {
  setWindowWidth(width);
  server.use(
    http.get(`${API_URL}/invitations/${TOKEN}`, () => HttpResponse.json(PREVIEW)),
    ...shellHandlers(),
  );

  const { wrapper } = await mountShellAt("/");
  await vi.waitFor(() => {
    expect(wrapper.find("main").text()).not.toContain(enUS.states.loading);
  });

  return wrapper;
}

async function untilDialogShown(): Promise<void> {
  await vi.waitFor(() => {
    expect(screen().find('[data-test="invitation-link"]').exists()).toBe(true);
  });
}

async function openDialog(wrapper: VueWrapper): Promise<void> {
  await wrapper.get(`main a[aria-label="${enUS.home.join}"]`).trigger("click");
  await untilDialogShown();
}

/** Pastes a text in the dialog and sends it. */
async function paste(text: string): Promise<void> {
  await screen().get('[role="dialog"] input').setValue(text);
  await screen().get('[role="dialog"] form').trigger("submit");
  await flushPromises();
}

async function untilErrorIs(message: string): Promise<void> {
  await vi.waitFor(() => {
    expect(screen().get('[role="dialog"]').text()).toContain(message);
  });
}

describe("reading of an invitation link", () => {
  const router = createAppRouter(createMemoryHistory());

  test.each([
    ["the link of an invitation", LINK, { kind: "token", token: TOKEN }],
    ["a link with spaces around it", `  ${LINK}\n`, { kind: "token", token: TOKEN }],
    ["a link whose token is encoded", new URL(invitationPath("a b/c"), ORIGIN).href, { kind: "token", token: "a b/c" }],
    ["a link with a query and a hash", `${LINK}?utm=x#top`, { kind: "token", token: TOKEN }],
    ["a bare token", TOKEN, { kind: "notLink" }],
    ["a link without its scheme", LINK.replace(/^https?:\/\//u, ""), { kind: "notLink" }],
    ["a link of another protocol", `ftp://${new URL(ORIGIN).host}${invitationPath(TOKEN)}`, { kind: "notLink" }],
    ["the link of another server", `https://other.example${invitationPath(TOKEN)}`, { kind: "otherServer" }],
    ["another page of this server", new URL(`/groups/${ITALY.id}`, ORIGIN).href, { kind: "notInvitation" }],
    ["the join path without a token", new URL("/join", ORIGIN).href, { kind: "notInvitation" }],
    ["a path below an invitation", `${LINK}/more`, { kind: "notInvitation" }],
  ])("reads %s", (_name, text, expected) => {
    expect(readInvitationLink(text, router, ORIGIN)).toEqual(expected);
  });

  test("reads a link in a browser without URL.parse, which the build targets include", () => {
    vi.spyOn(URL, "parse").mockImplementation(() => {
      throw new TypeError("URL.parse is not a function.");
    });

    expect(readInvitationLink(LINK, router, ORIGIN)).toEqual({ kind: "token", token: TOKEN });
    expect(readInvitationLink(TOKEN, router, ORIGIN)).toEqual({ kind: "notLink" });
  });
});

describe("join dialog", () => {
  test("opens from the Join a group button of the overview, not from the form of a new group", async () => {
    const wrapper = await openOverview();

    expect(wrapper.get(`main a[aria-label="${enUS.home.join}"]`).attributes("href")).toBe("/join");
    await openDialog(wrapper);

    expect(screen().get('[role="dialog"]').text()).toContain(enUS.joinLink.title);
    expect(screen().find('input[name="title"]').exists()).toBe(false);
  });

  test("opens the page of the invitation of a valid link, in place of the dialog", async () => {
    const wrapper = await openOverview();
    const router = wrapper.vm.$router;
    await openDialog(wrapper);

    await paste(LINK);

    await vi.waitFor(() => {
      expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.join);
    });
    expect(router.currentRoute.value.params["token"]).toBe(TOKEN);
    await vi.waitFor(() => {
      expect(wrapper.get("h1").text()).toBe(enUS.join.title.replace("{title}", ITALY.title));
    });
    expect(screen().find('[data-test="invitation-link"]').exists()).toBe(false);

    router.back();
    await vi.waitFor(() => {
      expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.home);
    });
  });

  test.each([
    ["nothing", "", enUS.joinLink.errors.required],
    ["a text that is not a link", TOKEN, enUS.joinLink.errors.notLink],
    ["the link of another server", `https://other.example${invitationPath(TOKEN)}`, enUS.joinLink.errors.otherServer],
    ["another link of this server", new URL(`/groups/${ITALY.id}`, ORIGIN).href, enUS.joinLink.errors.notInvitation],
  ])("refuses %s with a message, without leaving the dialog", async (_name, text, message) => {
    const wrapper = await openOverview();
    await openDialog(wrapper);

    await paste(text);

    await untilErrorIs(message);
    expect(wrapper.vm.$router.currentRoute.value.name).toBe(ROUTE_NAMES.joinWithLink);
  });

  /* An error shown as the field loses the focus would move the button under the pointer, and lose its click. */
  test.each([
    ["empty", ""],
    ["filled with a text that is not a link", TOKEN],
  ])("shows no error as the focus leaves the field %s", async (_name, text) => {
    const wrapper = await openOverview();
    await openDialog(wrapper);
    const input = screen().get('[role="dialog"] input');

    if (text !== "") {
      await input.setValue(text);
    }

    await input.trigger("blur");
    await flushPromises();

    expect(screen().get('[role="dialog"]').text()).not.toContain(enUS.joinLink.errors.required);
    expect(screen().get('[role="dialog"]').text()).not.toContain(enUS.joinLink.errors.notLink);
  });

  test("opens from the choice of the floating button of a phone", async () => {
    const wrapper = await openOverview(WIDTHS.phone);
    await wrapper.get('[data-test="group-actions-fab"] button').trigger("click");

    const join = wrapper.findAll('[data-test="group-actions-fab"] a').find((link) => link.text() === enUS.home.join);
    expect(join?.attributes("href")).toBe("/join");
  });

  test("opens from the form of a new group, which the sidebar opens to create or join", async () => {
    const wrapper = await openOverview();
    /* The window of this width shows the icon rail, whose button the label names. */
    await wrapper.get(`a[href="/groups/new"][aria-label="${enUS.nav.createOrJoinGroup}"]`).trigger("click");
    await vi.waitFor(() => {
      expect(screen().find('[data-test="join-instead"] a').exists()).toBe(true);
    });

    await screen().get('[data-test="join-instead"] a').trigger("click");

    await untilDialogShown();
    expect(wrapper.vm.$router.currentRoute.value.name).toBe(ROUTE_NAMES.joinWithLink);
  });

  test("keeps the token out of the console, the storage of the browser and its form history", async () => {
    const written: unknown[] = [];
    for (const method of ["debug", "log", "info", "warn", "error"] as const) {
      vi.spyOn(console, method).mockImplementation((...values: unknown[]) => {
        written.push(...values.map(String));
      });
    }

    const wrapper = await openOverview();
    await openDialog(wrapper);
    expect(screen().get<HTMLInputElement>('[role="dialog"] input').attributes("autocomplete")).toBe("off");

    await paste(LINK);
    await vi.waitFor(() => {
      expect(wrapper.vm.$router.currentRoute.value.name).toBe(ROUTE_NAMES.join);
    });

    expect(written.join("\n")).not.toContain(TOKEN);
    expect(JSON.stringify([localStorage, sessionStorage])).not.toContain(TOKEN);
  });
});
