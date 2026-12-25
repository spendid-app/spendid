import UIcon from "@nuxt/ui/components/Icon.vue";
import { useToast } from "@nuxt/ui/composables";
import ui from "@nuxt/ui/vue-plugin";
import { mount } from "@vue/test-utils";
import { expect, vi } from "vitest";
import { createApp } from "vue";
import { TOAST_STYLES, type ToastType } from "../../config/toasts";

/**
 * Selector of an alert drawn in the page.
 *
 * A toast on the screen also puts a hidden `role="alert"` in the page, for assistive technology: it has no slot.
 */
export const PAGE_ALERT = '[role="alert"][data-slot="root"]';

/** The toasts on the screen, which the toaster places in a viewport outside the application. */
export function toastElements(): HTMLElement[] {
  return [...document.body.querySelectorAll<HTMLElement>('[data-slot="viewport"] > li[data-slot="base"]')];
}

/** Title and description of each toast on the screen. */
export function toastTexts(): string[] {
  return toastElements().map((toast) =>
    [toastText(toast, "title"), toastText(toast, "description")].filter((text) => text !== undefined).join(" "),
  );
}

/** Waits until the only toast on the screen shows a text, such as the message of a failure. */
export async function untilOnlyToastIs(text: string): Promise<void> {
  await vi.waitFor(() => {
    expect(toastTexts()).toEqual([text]);
  });
}

/** The element that tells the toasts of an urgency to a screen reader. */
export function announcerOf(urgency: "assertive" | "polite"): HTMLElement {
  const [announcer, ...others] = document.querySelectorAll<HTMLElement>(`body > [aria-live="${urgency}"]`);

  if (announcer === undefined || others.length > 0) {
    throw new Error(`The page does not have one ${urgency} announcer.`);
  }

  return announcer;
}

/** Closes a toast with its own button. */
export function closeToast(toast: HTMLElement | undefined): void {
  toast?.querySelector<HTMLElement>('[data-slot="close"]')?.click();
}

/** Drawing of the leading icon of a toast. */
function toastIconMarkup(toast: HTMLElement | undefined): string | undefined {
  return toast?.querySelector('svg[data-slot="icon"]')?.innerHTML;
}

/**
 * Drawing of an icon of the bundle, to compare with the icon of a toast, which shows as an SVG without its name.
 *
 * @param name - The name of the icon (`i-tabler-*`).
 */
async function iconMarkup(name: string): Promise<string> {
  const wrapper = mount(UIcon, { props: { name }, global: { plugins: [ui] } });
  await vi.waitFor(() => {
    if (!wrapper.find("svg").exists()) {
      throw new Error(`The icon ${name} is not drawn yet.`);
    }
  });
  const markup = wrapper.get("svg").element.innerHTML;
  wrapper.unmount();

  return markup;
}

/**
 * Waits for the only toast on the screen, and checks that it shows the icon of its type.
 *
 * @returns The toast, to read its texts and its buttons.
 */
export async function untilToastOf(type: ToastType): Promise<HTMLElement> {
  const icon = await iconMarkup(TOAST_STYLES[type].icon);

  return await vi.waitFor(() => {
    const [toast, ...others] = toastElements();

    if (toast === undefined || others.length > 0 || toastIconMarkup(toast) !== icon) {
      throw new Error(`The page does not show one toast of type ${type}.`);
    }

    return toast;
  });
}

/** Text of a part of a toast. */
export function toastText(toast: HTMLElement, part: "title" | "description"): string | undefined {
  return toast.querySelector(`[data-slot="${part}"]`)?.textContent;
}

/** Presses the action that a toast offers, by its label. */
export function pressToastAction(toast: HTMLElement, label: string): void {
  [...toast.querySelectorAll("button")].find((button) => button.textContent.trim() === label)?.click();
}

/** Milliseconds that each toast on the screen stays, which the page does not show. */
export function toastDurations(): (number | undefined)[] {
  return createApp({}).runWithContext(() => useToast().toasts.value.map(({ duration }) => duration));
}

/**
 * Removes the toasts that a test left: Nuxt UI keeps them in a state shared by every application.
 *
 * It removes a toast that was taken away after a delay, by its identifier: the next test would lose its own one.
 */
export async function clearToasts(): Promise<void> {
  const { toasts, clear } = createApp({}).runWithContext(() => useToast());
  await vi.waitUntil(() => toasts.value.every(({ open }) => open !== false));
  clear();
}
