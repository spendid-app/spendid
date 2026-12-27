import UApp from "@nuxt/ui/components/App.vue";
import ui from "@nuxt/ui/vue-plugin";
import { enableAutoUnmount, mount, type VueWrapper } from "@vue/test-utils";
import { createPinia } from "pinia";
import { afterEach, describe, expect, test, vi } from "vitest";
import { defineComponent, h, nextTick, useTemplateRef } from "vue";
import TooltipButton from "../../components/TooltipButton.vue";
import { useFormSubmission } from "../../composables/shell/formSubmission";
import { useShortcuts } from "../../composables/shell/shortcuts";
import { SHORTCUTS } from "../../config/shortcuts";
import { createAppI18n } from "../../i18n";
import { usePreferencesStore } from "../../stores/preferences";
import { stubPointer } from "../support/browser";

enableAutoUnmount(afterEach);
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const PAGE_KEY = SHORTCUTS.addExpense.key;
const DIALOG_KEY = SHORTCUTS.editExpense.key;

/** The page of a test, and what its shortcuts ran. */
interface Page {
  wrapper: VueWrapper;
  ran: string[];
}

/** What a dialog of its own shortcuts holds, as the detail of an expense. */
function dialogContent(ran: string[]): ReturnType<typeof defineComponent> {
  return defineComponent({
    name: "DialogProbe",
    setup() {
      useShortcuts({ editExpense: () => ran.push("dialog") }, { within: useTemplateRef<Element>("content") });

      return () => h("p", { ref: "content" });
    },
  });
}

/** Opens a page that has shortcuts, over which a test may open layers, the first one having shortcuts too. */
function openPage(layers: readonly string[] = []): Page {
  const ran: string[] = [];
  const DialogContent = dialogContent(ran);
  const wrapper = mount(
    defineComponent({
      name: "PageProbe",
      setup() {
        useShortcuts({ addExpense: () => ran.push("page"), expenses: () => ran.push("section") });

        return () =>
          h(UApp, () => [
            h(TooltipButton, { tooltip: "Add", label: "Add", tooltipDisabled: true, shortcut: "addExpense" }),
            h("input"),
            h("textarea"),
            h("button", { role: "combobox" }),
            h("span", { contenteditable: "true", role: "spinbutton" }),
            ...layers.map((role, index) => h("div", { role }, index === 0 ? h(DialogContent) : [])),
          ]);
      },
    }),
    { attachTo: document.body, global: { plugins: [createPinia(), createAppI18n(), ui] } },
  );

  return { wrapper, ran };
}

/** Presses a key on an element, the page by default, and tells whether the browser still does something with it. */
function pressKey(init: KeyboardEventInit, target: Element = document.body): boolean {
  return target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
}

describe("a shortcut", () => {
  test("runs, and the key does nothing else", () => {
    const { ran } = openPage();

    expect(pressKey({ key: PAGE_KEY })).toBe(false);
    expect(ran).toEqual(["page"]);
  });

  test("of a digit runs from its key on a keyboard that types it with Shift only", () => {
    const { ran } = openPage();

    pressKey({ key: "&", code: "Digit1" });

    expect(ran).toEqual(["section"]);
  });

  test.each(["input", "textarea", '[role="combobox"]', '[role="spinbutton"]'])("leaves the key to %s", (field) => {
    const { wrapper, ran } = openPage();

    expect(pressKey({ key: PAGE_KEY }, wrapper.get(field).element)).toBe(true);
    expect(ran).toEqual([]);
  });

  test.each([
    ["with Ctrl, for the browser", { ctrlKey: true }],
    ["with Command, for the browser", { metaKey: true }],
    ["with Alt, for the browser", { altKey: true }],
    ["held down", { repeat: true }],
  ])("ignores its key %s", (_case, modifiers) => {
    const { ran } = openPage();

    expect(pressKey({ key: PAGE_KEY, ...modifiers })).toBe(true);
    expect(ran).toEqual([]);
  });

  test.each(["dialog", "menu"])("of the page waits for the %s over it to close", (role) => {
    const { ran } = openPage([role]);

    pressKey({ key: PAGE_KEY });

    expect(ran).toEqual([]);
  });

  test("of a dialog runs until another one opens over it", () => {
    const first = openPage(["dialog"]);
    pressKey({ key: DIALOG_KEY });
    first.wrapper.unmount();
    const second = openPage(["dialog", "dialog"]);
    pressKey({ key: DIALOG_KEY });

    expect(first.ran).toEqual(["dialog"]);
    expect(second.ran).toEqual([]);
  });

  test("neither runs nor shows once the user turned the shortcuts off", async () => {
    const { wrapper, ran } = openPage();
    const button = wrapper.get("button");
    expect(button.attributes("aria-keyshortcuts")).toBe(PAGE_KEY.toUpperCase());

    usePreferencesStore(wrapper.vm.$pinia).shortcuts = false;
    await nextTick();

    expect(pressKey({ key: PAGE_KEY })).toBe(true);
    expect(ran).toEqual([]);
    expect(button.attributes("aria-keyshortcuts")).toBeUndefined();
  });

  test("does not show on a touch screen, and still runs for a keyboard plugged into it", () => {
    stubPointer("coarse");
    const { wrapper, ran } = openPage();

    pressKey({ key: PAGE_KEY });

    expect(wrapper.get("button").attributes("aria-keyshortcuts")).toBeUndefined();
    expect(ran).toEqual(["page"]);
  });

  test("shows in the tooltip of its button, even one that shows its text", async () => {
    const { wrapper } = openPage();

    wrapper.get("button").element.focus();

    await vi.waitFor(() => {
      expect(document.querySelector('[role="tooltip"]')?.textContent.toLowerCase()).toContain(PAGE_KEY);
    });
  });
});

/** Opens a page with a form, and counts how many times the form is sent. */
function openForm(): { form: VueWrapper; onSubmit: ReturnType<typeof vi.fn> } {
  const onSubmit = vi.fn((event: Event) => {
    event.preventDefault();
  });
  const form = mount(
    defineComponent({
      name: "FormProbe",
      setup() {
        useFormSubmission();

        return () =>
          h("form", { onSubmit }, [
            h("textarea"),
            h("button", { type: "button", role: "combobox" }),
            h("span", { "data-segment": "day" }),
            h("a", { href: "#" }),
            h("button", { type: "button", "data-test": "cancel" }),
          ]);
      },
    }),
    { attachTo: document.body, global: { plugins: [createPinia(), createAppI18n()] } },
  );

  return { form, onSubmit };
}

describe("the shortcut that sends a form", () => {
  const SEND: KeyboardEventInit = { key: "Enter", ctrlKey: true };

  test.each(["textarea", '[role="combobox"]'])("sends it from %s, where Enter does something else", (field) => {
    const { form, onSubmit } = openForm();

    expect(pressKey(SEND, form.get(field).element)).toBe(false);
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  test.each([
    ["a link, which the browser opens in another tab", "a"],
    ["a button that does something else, such as Cancel", '[data-test="cancel"]'],
    ["a part of a date, whose field sends the form itself", "[data-segment]"],
  ])("leaves the keys to %s", (_case, element) => {
    const { form, onSubmit } = openForm();

    expect(pressKey(SEND, form.get(element).element)).toBe(true);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
