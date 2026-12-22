import UIcon from "@nuxt/ui/components/Icon.vue";
import { useToast } from "@nuxt/ui/composables";
import ui from "@nuxt/ui/vue-plugin";
import { mount } from "@vue/test-utils";
import { vi } from "vitest";
import { createApp } from "vue";

/** The toasts on the screen, which the toaster places in a viewport outside the application. */
export function toastElements(): HTMLElement[] {
  return [...document.body.querySelectorAll<HTMLElement>('[data-slot="viewport"] > li[data-slot="base"]')];
}

/** Drawing of the leading icon of a toast. */
export function toastIconMarkup(toast: HTMLElement | undefined): string | undefined {
  return toast?.querySelector('svg[data-slot="icon"]')?.innerHTML;
}

/**
 * Drawing of an icon of the bundle, to compare with the icon of a toast, which shows as an SVG without its name.
 *
 * @param name - The name of the icon (`i-tabler-*`).
 */
export async function iconMarkup(name: string): Promise<string> {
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

/** Removes the toasts that a test left: Nuxt UI keeps them in a state shared by every application. */
export function clearToasts(): void {
  createApp({}).runWithContext(() => {
    useToast().clear();
  });
}
