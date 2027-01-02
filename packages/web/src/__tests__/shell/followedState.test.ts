import { expect, test } from "vitest";
import { effectScope, nextTick, shallowRef } from "vue";
import { useFollowedState } from "../../composables/shell/followedState";

test("a change made elsewhere shows in the untouched fields, and leaves what the user typed", async () => {
  const source = shallowRef({ name: "Restaurant", icon: "🍕" });
  const scope = effectScope();
  const state = scope.run(() => useFollowedState(() => ({ ...source.value })));

  if (state === undefined) {
    throw new Error("The scope did not run.");
  }

  state.name = "Dinner";
  source.value = { name: "Groceries", icon: "🛒" };
  await nextTick();

  expect(state).toEqual({ name: "Dinner", icon: "🛒" });
  scope.stop();
});
