import { DOMWrapper, flushPromises, type VueWrapper } from "@vue/test-utils";
import { vi } from "vitest";

/** An element of the page, known to exist. */
export type Found<Node extends Element = Element> = Omit<DOMWrapper<Node>, "exists">;

/** The whole document: dialogs and menus are drawn outside of the mounted application. */
export function screen(): DOMWrapper<HTMLElement> {
  return new DOMWrapper(document.body);
}

/** Presses the element of a `data-test` name, once the page shows it. */
export async function press(name: string): Promise<void> {
  const button = await vi.waitFor(() => screen().get(`[data-test="${name}"]`));
  await button.trigger("click");
  await flushPromises();
}

/** Confirms what a dialog asks, once it is open. */
export async function confirmDialog(): Promise<void> {
  await press("confirm");
}

/** Types in the fields of a form, by their names. */
export async function fill(wrapper: VueWrapper, fields: Record<string, string>): Promise<void> {
  await Promise.all(
    Object.entries(fields).map(async ([name, value]) => {
      await wrapper.get(`input[name="${name}"]`).setValue(value);
    }),
  );
}

/** Sends the only form of a page, or of the whole document for one that a dialog holds. */
export async function submit(page: VueWrapper | DOMWrapper<HTMLElement> = screen()): Promise<void> {
  await page.get("form").trigger("submit");
  await flushPromises();
}

/** The items of the menu on screen, none while it is closed. */
export function menuItems(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
}

/** Opens the menu of a button as a mouse does, and gives its items. */
export async function openMenu(button: Found): Promise<HTMLElement[]> {
  button.element.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }));
  await button.trigger("click");

  return await vi.waitFor(() => {
    const items = menuItems();

    if (items.length === 0) {
      throw new Error("The menu is not open.");
    }

    return items;
  });
}

/** The label of an item of a menu, without the keys of its shortcut. */
export function itemLabel(item: HTMLElement): string | undefined {
  return item.querySelector('[data-slot="itemLabel"]')?.textContent.trim();
}

/** The item of a menu that shows a label, apart from its hint and its initials. */
export function itemLabelled(items: readonly HTMLElement[], label: string): HTMLElement {
  const item = items.find((element) => itemLabel(element) === label);

  if (item === undefined) {
    throw new Error(`The menu has no "${label}".`);
  }

  return item;
}

/** Opens the menu of a button and picks one of its items. */
export async function pickInMenu(button: Found, label: string): Promise<void> {
  itemLabelled(await openMenu(button), label).click();
}

/** What a test reads from a select, and how it picks a value in it. */
interface SelectHandle {
  prop: (name: string) => unknown;
  choose: (value: string) => void;
}

/** The select of a `data-test` name, whose list jsdom cannot open. */
export function selectOf(wrapper: VueWrapper, name: string): SelectHandle {
  const select = ["Select", "SelectMenu"]
    .flatMap((component) => wrapper.findAllComponents({ name: component }))
    .find((each) => each.vm.$attrs["data-test"] === name);

  if (select === undefined) {
    throw new Error(`No select is named "${name}".`);
  }

  return {
    prop: (prop) => select.props(prop),
    choose: (value) => {
      select.vm.$emit("update:modelValue", value);
    },
  };
}
