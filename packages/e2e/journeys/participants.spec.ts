import { actOnParticipant, confirm, participantRow, visitGroup } from "../support/screens";
import { expect, participantId, prepareGroup, test } from "../support/test";
import { text } from "../support/text";

test("the participants are added, renamed, archived, reactivated and deleted", async ({ alice }) => {
  const { page, api } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const alicesId = participantId(group, "Alice");

  await api.addExpenses(group, [
    { title: "Dinner", amountMinor: 1000, payerId: alicesId, sharedBy: [alicesId, participantId(group, "Bob")] },
  ]);
  await visitGroup(page, group.id, "participants");

  await test.step("add", async () => {
    await page.getByTestId("new-participant-name").fill("Dave");
    await page.getByTestId("add").click();
    await expect(participantRow(page, "Dave")).toBeVisible();
    await expect(page.getByTestId("new-participant-name")).toHaveValue("");
  });

  await test.step("rename", async () => {
    await participantRow(page, "Dave").getByTestId("rename").click();
    await page.getByTestId("participant-name").fill("David");
    await page.getByTestId("save-name").click();
    await expect(participantRow(page, "David")).toBeVisible();
  });

  await test.step("archive one who has expenses", async () => {
    await actOnParticipant(page, "Bob", "archive");
    await expect(participantRow(page, "Bob")).toContainText(text("participants.archived"));
  });

  await test.step("reactivate", async () => {
    await actOnParticipant(page, "Bob", "reactivate");
    await expect(participantRow(page, "Bob")).not.toContainText(text("participants.archived"));
  });

  await test.step("delete one who has none", async () => {
    await actOnParticipant(page, "David", "delete");
    await confirm(page);
    await expect(participantRow(page, "David")).toHaveCount(0);
  });

  await page.reload();
  await expect(page.getByTestId("participant")).toHaveCount(3);
});
