import { Api } from "../support/api";
import { registerConfirmed, signOut, submitSignIn, submitSignUp } from "../support/auth-screens";
import { INVITATION_REQUESTS, PHONE_WINDOW } from "../support/config";
import { linkMailedTo, mailsTo } from "../support/mails";
import {
  confirm,
  dialog,
  field,
  groupHeading,
  joinChoice,
  participantRow,
  toast,
  visitGroup,
} from "../support/screens";
import { expect, newAccount, participantId, prepareGroup, test } from "../support/test";
import type { MessageKey } from "../support/text";
import { text } from "../support/text";

test("a link that is unknown or malformed says so and leads to the overview", async ({ alice }) => {
  const { page } = alice;

  for (const token of ["unknown", "%20", "a".repeat(300), "a%2Fb", "%E0%A4%A", "🦊"]) {
    await page.goto(`/join/${token}`);
    await expect.soft(page.getByTestId("invalid-invitation"), `Token "${token}"`).toBeVisible();
  }

  await page.getByRole("link", { name: text("states.toOverview") }).click();
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
});

test("an invitation that could not be read is read again", async ({ alice, newPerson }) => {
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const { page } = await newPerson("Bob");

  await page.route(INVITATION_REQUESTS, async (route) => await route.abort());
  await page.goto(`/join/${group.invitationToken}`);
  await expect(page.getByText(text("states.errorTitle"))).toBeVisible();
  await page.unroute(INVITATION_REQUESTS);
  await page.getByRole("button", { name: text("states.retry") }).click();
  await expect(joinChoice(page, "Bob")).toBeVisible();
});

test("the owner regenerates the link, and the former one no longer works", async ({ alice, newPerson }) => {
  const { page } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const bob = await newPerson("Bob");

  await visitGroup(page, group.id);
  await page.getByRole("button", { name: text("group.invite"), exact: true }).click();

  const link = dialog(page).getByTestId("invitation-link");
  const formerLink = await link.inputValue();

  await dialog(page).getByTestId("regenerate-invitation").click();
  await confirm(page);
  await expect(link).not.toHaveValue(formerLink);

  await bob.page.goto(formerLink);
  await expect(bob.page.getByTestId("invalid-invitation")).toBeVisible();
  await bob.page.goto(await link.inputValue());
  await expect(bob.page.getByTestId("join-choices")).toBeVisible();
});

test("a regeneration that failed says so over the dialog of a phone", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await page.setViewportSize(PHONE_WINDOW);
  await page.goto(`/groups/${group.id}/expenses?dialog=invite`);
  await expect(dialog(page).getByTestId("invitation-link")).toBeVisible();
  await page.route("**/invitation/regenerate", async (route) => await route.abort());
  await dialog(page).getByTestId("regenerate-invitation").click();
  await confirm(page);
  await expect(toast(page)).toContainText(text("errors.unreachable"));
  // The click fails when something covers the toast.
  await toast(page).locator('[data-slot="close"]').click();
  await expect(toast(page)).toHaveCount(0);
  await expect(dialog(page).getByTestId("invitation-link")).toBeVisible();
});

test("a link regenerated while the form is open is refused without joining", async ({ alice, newPerson }) => {
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const { page, api } = await newPerson("Bob");

  await page.goto(`/join/${group.invitationToken}`);
  await joinChoice(page, "Bob").click();
  await alice.api.regenerateInvitation(group.id);
  await page.getByTestId("join").click();
  await expect(page.getByTestId("invalid-invitation")).toBeVisible();
  expect(await api.groupIds()).toEqual([]);
});

test("only the owner can regenerate the link", async ({ alice, newPerson }) => {
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const { page, api } = await newPerson("Bob");

  await api.join(group.invitationToken, { participantId: participantId(group, "Bob") });
  await visitGroup(page, group.id);
  await page.getByRole("button", { name: text("group.invite"), exact: true }).click();
  await expect(dialog(page).getByTestId("invitation-link")).toHaveValue(new RegExp(group.invitationToken, "u"));
  await expect(dialog(page).getByTestId("regenerate-invitation")).toHaveCount(0);
});

test("a member who opens the link goes straight to the group", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await page.goto(`/join/${group.invitationToken}`);
  await expect(page).toHaveURL(new RegExp(`/groups/${group.id}/expenses$`, "u"));
});

test("a visitor with an account signs in and comes back to the invitation", async ({ alice, newPerson }) => {
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const { page, account } = await newPerson("Bob");

  await page.context().clearCookies();
  await page.goto(`/join/${group.invitationToken}`);
  await expect(page.getByTestId("invited")).toBeVisible();
  await expect(page.getByText(text("toasts.sessionLost.title"), { exact: true })).toHaveCount(0);
  await submitSignIn(page, account);
  await expect(page.getByTestId("join-choices")).toBeVisible();
});

test("a participant taken in the meantime is refused, and no longer offered", async ({ alice, newPerson }) => {
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const [bob, dave] = [await newPerson("Bob"), await newPerson("Dave")];

  await dave.page.goto(`/join/${group.invitationToken}`);
  await joinChoice(dave.page, "Bob").click();
  await bob.api.join(group.invitationToken, { participantId: participantId(group, "Bob") });
  await dave.page.getByTestId("join").click();
  await expect(toast(dave.page)).toContainText(text("errors.codes.participantTaken"));
  await expect(joinChoice(dave.page, "Bob")).toHaveCount(0);
  await joinChoice(dave.page, "Carol").click();
  await dave.page.getByTestId("join").click();
  await expect(groupHeading(dave.page, "Lisbon")).toBeVisible();
});

test("the form refuses no choice, a missing name and a name already taken", async ({ alice, newPerson }) => {
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const { page } = await newPerson("Dave");

  await page.goto(`/join/${group.invitationToken}`);
  await page.getByTestId("join").click();
  await expect(page.getByText(text("join.choiceRequired"))).toBeVisible();
  await joinChoice(page, text("join.someoneElse")).click();
  await page.getByTestId("join").click();
  await expect(page.getByText(text("participants.errors.required"))).toBeVisible();

  const name = field(page, text("join.name"));

  await name.fill("carol");
  await name.press("Enter");
  await expect(page.getByText(text("participants.errors.nameTaken", { name: "carol" }))).toBeVisible();
  // The name of a participant who has an account is known to the server only.
  await name.fill("ALICE");
  await name.press("Enter");
  await expect(toast(page)).toContainText(text("errors.codes.nameTaken"));
  await expect(name).toHaveValue("ALICE");
});

test("a group whose participants all have an account still accepts someone", async ({ alice, newPerson }) => {
  const group = await prepareGroup(alice, { title: "Lisbon" }, []);
  const { page } = await newPerson("Dave");

  await page.goto(`/join/${group.invitationToken}`);
  await expect(page.getByText(text("join.noneFree"))).toBeVisible();
  await expect(page.getByTestId("choice-name")).toHaveCount(2);
});

test("a double click joins once", async ({ alice, newPerson }) => {
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const { page, api } = await newPerson("Dave");

  await page.goto(`/join/${group.invitationToken}`);
  await joinChoice(page, text("join.someoneElse")).click();
  await field(page, text("join.name")).fill("Dave");
  await page.getByTestId("join").dblclick();
  await expect(groupHeading(page, "Lisbon")).toBeVisible();
  await expect(toast(page)).toHaveCount(0);
  expect(await api.groupIds()).toHaveLength(1);
});

test("the dialog that reads a link says what is wrong with it", async ({ alice, origin }) => {
  const { page } = alice;

  await page.goto("/join");

  const link = dialog(page).getByTestId("invitation-link");
  const refusals: readonly (readonly [string, MessageKey])[] = [
    ["", "joinLink.errors.required"],
    ["hello", "joinLink.errors.notLink"],
    ["javascript:alert(1)", "joinLink.errors.notLink"],
    ["https://other.example.com/join/token", "joinLink.errors.otherServer"],
    [`${origin}/account`, "joinLink.errors.notInvitation"],
    [`${origin}/join/`, "joinLink.errors.notInvitation"],
  ];

  for (const [typed, message] of refusals) {
    await link.fill(typed);
    await dialog(page).getByTestId("open-invitation").click();
    await expect.soft(dialog(page).getByText(text(message)), `Link "${typed}"`).toBeVisible({ timeout: 5000 });
  }
});

test("the link is copied to the clipboard", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await visitGroup(page, group.id);
  await page.getByRole("button", { name: text("group.invite"), exact: true }).click();
  await dialog(page).getByTestId("copy-invitation").click();
  await expect(dialog(page).getByText(text("invitation.copied"))).toBeVisible();
  expect(await page.evaluate(async () => await navigator.clipboard.readText())).toBe(
    await dialog(page).getByTestId("invitation-link").inputValue(),
  );
});

test("someone who left can come back with the link, as the same participant", async ({ alice, newPerson }) => {
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const { page, api, account } = await newPerson("Bob");

  await api.join(group.invitationToken, { participantId: participantId(group, "Bob") });
  await visitGroup(page, group.id, "settings");
  await page.getByTestId("leave-group").click();
  await confirm(page);
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
  await page.goto(`/join/${group.invitationToken}`);
  await joinChoice(page, "Bob").click();
  await page.getByTestId("join").click();
  await expect(groupHeading(page, "Lisbon")).toBeVisible();
  await visitGroup(page, group.id, "participants");
  await expect(participantRow(page, "Bob")).toContainText(text("participant.meHint"));
  await signOut(page);
  await submitSignIn(page, account);
  await expect(page.getByText("Lisbon").first()).toBeVisible();
});

test.describe("registration by invitation", () => {
  test.use({ serverName: "invite" });

  test("a wrong group link gives no right to register", async ({ page }) => {
    await page.goto("/join/unknown");
    await page.getByTestId("to-sign-up").click();
    await expect(page.getByTestId("invited")).toBeVisible();

    const account = newAccount("Eve");
    const code = field(page, text("auth.fields.registrationCode"));

    await expect(code).toHaveCount(0);
    await submitSignUp(page, account);
    await expect(page.getByTestId("auth-failure")).toContainText(text("auth.errors.invalidCode"));
    await expect(page.getByTestId("confirm-email")).toHaveCount(0);
    // The code that the link did not give can be typed instead.
    await expect(code).toHaveValue("");
    expect(await mailsTo(account.email)).toEqual([]);
  });

  test("the link of a group registers without a code, then leads to the group", async ({
    page,
    openDevice,
    origin,
  }) => {
    const owner = new Api(page, origin);

    await owner.signIn(await registerConfirmed(page, "Alice"));

    const group = await owner.createGroup({ title: "Lisbon" });
    const { page: visitor } = await openDevice();
    const account = newAccount("Bob");

    await visitor.goto(`/join/${group.invitationToken}`);
    await visitor.getByTestId("to-sign-up").click();
    await expect(visitor.getByTestId("invited")).toBeVisible();
    await submitSignUp(visitor, account);
    await expect(visitor.getByTestId("confirm-email")).toContainText(account.email);
    await visitor.goto(await linkMailedTo(account.email));
    await visitor.goto(`/join/${group.invitationToken}`);
    await submitSignIn(visitor, account);
    await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(text("join.title", { title: "Lisbon" }));
  });

  test("a confirmation link that was sent again leads back to the invitation", async ({ page, openDevice, origin }) => {
    const owner = new Api(page, origin);

    await owner.signIn(await registerConfirmed(page, "Alice"));

    const group = await owner.createGroup({ title: "Lisbon" });
    const { page: visitor } = await openDevice();
    const account = newAccount("Bob");

    await visitor.goto(`/join/${group.invitationToken}`);
    await visitor.getByTestId("to-sign-up").click();
    await submitSignUp(visitor, account);
    await visitor.getByTestId("resend-confirmation").click();
    await visitor.goto(await linkMailedTo(account.email, 1));
    await visitor.getByRole("link", { name: text("auth.signIn"), exact: true }).click();
    await submitSignIn(visitor, account);
    await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(text("join.title", { title: "Lisbon" }));
  });
});
