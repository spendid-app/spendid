import UForm from "@nuxt/ui/components/Form.vue";
import UFormField from "@nuxt/ui/components/FormField.vue";
import UInput from "@nuxt/ui/components/Input.vue";
import ui from "@nuxt/ui/vue-plugin";
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { defineComponent, h, reactive, type Component } from "vue";
import { z } from "zod";
import { useFirstField, useUntypedLeaving } from "../../composables/shell/firstField";
import { stubPointer } from "../support/browser";
import type { Found } from "../support/screen";

enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const REFUSAL = "The name is empty.";

/**
 * Opens a form of one mandatory field, and waits for it to take the focus if it does.
 *
 * @param state - What the form holds, which a test may fill as a synchronization does.
 */
async function openForm(onTouch: boolean, state = reactive({ name: "" })): Promise<VueWrapper> {
  const wrapper = mount(
    defineComponent({
      name: "FormProbe",
      setup() {
        const schema = z.object({ name: z.string().min(1, REFUSAL) });
        const firstField = useFirstField({ onTouch });
        useUntypedLeaving();

        return () =>
          h(UForm, { schema, state }, () =>
            h(UFormField, { name: "name" }, () =>
              h(UInput as Component, {
                ...firstField.value,
                modelValue: state.name,
                "onUpdate:modelValue": (name: string) => {
                  state.name = name;
                },
              }),
            ),
          );
      },
    }),
    { attachTo: document.body, global: { plugins: [ui] } },
  );
  await settle();

  return wrapper;
}

async function settle(): Promise<void> {
  await vi.runAllTimersAsync();
  await flushPromises();
}

function fieldOf(form: VueWrapper): Found<HTMLInputElement> {
  return form.get<HTMLInputElement>("input");
}

async function leave(form: VueWrapper): Promise<void> {
  fieldOf(form).element.blur();
  await settle();
}

describe("the first field of a form", () => {
  test.each([
    { pointer: "fine", onTouch: false, focused: true },
    { pointer: "coarse", onTouch: false, focused: false },
    { pointer: "coarse", onTouch: true, focused: true },
  ] as const)(
    "takes the focus: $focused, with a $pointer pointer and onTouch: $onTouch",
    async ({ pointer, onTouch, focused }) => {
      stubPointer(pointer);

      const form = await openForm(onTouch);

      expect(document.activeElement === fieldOf(form).element).toBe(focused);
    },
  );

  test("shows no error when it is left before anything is typed, until the form is sent", async () => {
    stubPointer("fine");
    const form = await openForm(false);

    await leave(form);
    expect(form.text()).not.toContain(REFUSAL);

    await form.get("form").trigger("submit");
    await settle();
    expect(form.text()).toContain(REFUSAL);
  });

  test("loses its error when it is left once something else filled it", async () => {
    stubPointer("fine");
    const state = reactive({ name: "" });
    const form = await openForm(false, state);
    await form.get("form").trigger("submit");
    await settle();
    expect(form.text()).toContain(REFUSAL);

    state.name = "Ana";
    await leave(form);

    expect(form.text()).not.toContain(REFUSAL);
  });

  test("shows its error when it is left emptied", async () => {
    stubPointer("fine");
    const form = await openForm(false);

    await fieldOf(form).setValue("Ana");
    await fieldOf(form).setValue("");
    await leave(form);

    expect(form.text()).toContain(REFUSAL);
  });
});
