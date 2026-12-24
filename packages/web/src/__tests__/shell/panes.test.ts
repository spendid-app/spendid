import { mount, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, test } from "vitest";
import { defineComponent, h, nextTick } from "vue";
import PaneSplitter from "../../components/PaneSplitter.vue";
import { usePaneChoice, type PaneWidths } from "../../composables/shell/paneChoice";
import { SIDEBAR_STORAGE_KEY } from "../../config/layout";
import { useSidebarStore } from "../../stores/sidebar";
import { useCleanBrowser } from "../support/shell";

useCleanBrowser();

const STORAGE_KEY = "pane-of-the-test";
const WIDTHS: PaneWidths = { rail: 4, default: 16, min: 12, max: 24 };

/** A pane on a side of the window, reduced to the separator that resizes it. */
function mountPane(side: "start" | "end" = "start"): VueWrapper {
  return mount(
    defineComponent({
      name: "PaneProbe",
      setup() {
        const { collapsed, widthRem, setCollapsed, setWidth } = usePaneChoice(STORAGE_KEY, WIDTHS);

        return () =>
          h(PaneSplitter, {
            controls: "pane",
            label: "Resize",
            collapsed: collapsed.value ?? false,
            widthRem: widthRem.value,
            widths: WIDTHS,
            side,
            onResize: setWidth,
            onCollapse: setCollapsed,
          });
      },
    }),
  );
}

/** The width that the separator tells, which is that of the rail for a collapsed pane. */
function widthOf(pane: VueWrapper): number {
  return Number(pane.get('[role="separator"]').attributes("aria-valuenow"));
}

/** Presses a key on the separator, and returns the width that the pane has then. */
async function widthAfter(pane: VueWrapper, key: string): Promise<number> {
  await pane.get('[role="separator"]').trigger("keydown", { key });
  await nextTick();

  return widthOf(pane);
}

describe("separator of a pane", () => {
  test("moves with the arrow keys, which widen a pane away from its side of the window", async () => {
    expect(await widthAfter(mountPane("start"), "ArrowRight")).toBe(WIDTHS.default + 1);
    localStorage.clear();
    expect(await widthAfter(mountPane("end"), "ArrowLeft")).toBe(WIDTHS.default + 1);
  });

  test("goes to the bounds with Home and End, and collapses the pane below the narrowest", async () => {
    const pane = mountPane();

    expect(await widthAfter(pane, "End")).toBe(WIDTHS.max);
    expect(await widthAfter(pane, "ArrowRight")).toBe(WIDTHS.max);
    expect(await widthAfter(pane, "Home")).toBe(WIDTHS.min);
    expect(await widthAfter(pane, "ArrowLeft")).toBe(WIDTHS.rail);
    expect(await widthAfter(pane, "ArrowRight")).toBe(WIDTHS.min);
  });

  test("collapses and restores the pane with Enter, and the choice is kept", async () => {
    const first = mountPane();
    expect(await widthAfter(first, "ArrowRight")).toBe(WIDTHS.default + 1);
    expect(await widthAfter(first, "Enter")).toBe(WIDTHS.rail);
    first.unmount();

    const again = mountPane();

    expect(widthOf(again)).toBe(WIDTHS.rail);
    expect(await widthAfter(again, "Enter")).toBe(WIDTHS.default + 1);
  });

  test("ignores a stored choice it cannot read", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ collapsed: "yes", widthRem: "wide" }));

    expect(widthOf(mountPane())).toBe(WIDTHS.default);
  });
});

describe("sidebar", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  test("follows the layout until the user chooses, then keeps their choice at every width", () => {
    expect(useSidebarStore().collapsedFor("normal")).toBe(true);
    expect(useSidebarStore().collapsedFor("large")).toBe(false);

    localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify({ collapsed: false, widthRem: null }));
    setActivePinia(createPinia());
    expect(useSidebarStore().collapsedFor("normal")).toBe(false);

    useSidebarStore().setCollapsed(true);
    expect(useSidebarStore().collapsedFor("large")).toBe(true);
  });
});
