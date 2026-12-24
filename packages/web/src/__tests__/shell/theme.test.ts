import UAlert from "@nuxt/ui/components/Alert.vue";
import UBadge from "@nuxt/ui/components/Badge.vue";
import UButton from "@nuxt/ui/components/Button.vue";
import UPageCard from "@nuxt/ui/components/PageCard.vue";
import ui from "@nuxt/ui/vue-plugin";
import { mount } from "@vue/test-utils";
import { describe, expect, test, vi } from "vitest";
import mainStylesheet from "../../assets/css/main.css?raw";
import { uiColorsStylesheet } from "../../build/uiColors";
import { uiColors, uiTones } from "../../config/theme";
import { blend, contrast, darken, parseColor } from "../support/contrast";
import type { Rgb } from "../support/contrast";
import { useMockedApi } from "../support/api";
import { ITALY, WIDTHS, mountShellAt, setWindowWidth, shellHandlers, useCleanBrowser } from "../support/shell";

const server = useMockedApi();
useCleanBrowser();

/** Contrast that WCAG 2.2 AA asks of a text (criterion 1.4.3). */
const READABLE = 4.5;

const ACCENTS = ["primary", "secondary", "success", "info", "warning", "error"] as const;
const SECONDARY_TEXTS = ["text-muted", "text-dimmed"] as const;

/** Backgrounds that Nuxt UI gives each theme, and the text it writes on a solid color. */
const THEMES = [
  { theme: "light", page: "#ffffff", elevated: "--ui-color-neutral-100", inverted: "#ffffff" },
  {
    theme: "dark",
    page: "--ui-color-neutral-900",
    elevated: "--ui-color-neutral-800",
    inverted: "--ui-color-neutral-900",
  },
] as const;

/** Color of a button under the pointer, as the stylesheet mixes it. */
const DARKENED = /^color-mix\(in oklab, var\((--[\w-]+)\), black (\d+)%\)$/;

/** Opaque tint of an alert, as the stylesheet mixes it. */
const TINTED = /^color-mix\(in srgb, var\((--[\w-]+)\) (\d+)%, var\((--[\w-]+)\)\)$/;

const DECLARATION = /(--ui-[\w-]+): (?:var\((--[\w-]+)(?:, ([^;]+))?\)|([^;]+));/g;

/** Reads a color of the stylesheet as a theme resolves it, or a color written as it is. */
function colorReader(theme: "light" | "dark"): (color: string) => Rgb {
  const stylesheet = uiColorsStylesheet(uiColors, uiTones);
  const [common = "", dark = ""] = stylesheet.split(".dark {");
  // Nuxt UI declares the color of the page itself.
  const page = THEMES.find((candidate) => candidate.theme === theme)?.page ?? "";
  const values = new Map<string, string>([["--ui-bg", page]]);

  for (const [, name = "", variable = "", fallback, value] of (theme === "dark" ? common + dark : common).matchAll(
    DECLARATION,
  )) {
    values.set(name, value ?? fallback ?? variable);
  }

  const read = (color: string): Rgb => {
    const value = values.get(color) ?? color;
    const [, darkened, black] = DARKENED.exec(value) ?? [];

    if (darkened !== undefined) {
      return darken(read(darkened), Number(black) / 100);
    }

    const [, tint, share, under] = TINTED.exec(value) ?? [];

    if (tint !== undefined && under !== undefined) {
      return blend(read(tint), read(under), Number(share) / 100);
    }

    return value === color ? parseColor(color) : read(value);
  };

  return read;
}

/** Reads the tone of the amounts of a balance: the stylesheet declares that of the light theme, then of the dark one. */
function amountTone(side: "owed" | "owe", theme: "light" | "dark"): Rgb {
  const [light, dark, ...others] = [...mainStylesheet.matchAll(new RegExp(`--color-${side}: ([^;]+);`, "g"))];

  expect(others).toEqual([]);

  return parseColor((theme === "light" ? light : dark)?.[1] ?? "");
}

type Accent = (typeof ACCENTS)[number];

/** Reads the only number that a pattern finds in the classes of an element, a percentage, as a share. */
function shareIn(classes: readonly string[], pattern: RegExp): number {
  const found = classes.flatMap((name) => pattern.exec(name)?.[1] ?? []);

  // A second class would be the default one, that the application failed to replace.
  expect(found).toHaveLength(1);

  return Number(found[0]) / 100;
}

/** Classes of an alert and of its description. */
function alertClasses(color: Accent): { root: string[]; description: string[] } {
  const alert = mount(UAlert, {
    props: { color, variant: "subtle", description: "Sent" },
    global: { plugins: [ui] },
  });

  return { root: alert.classes(), description: alert.get("[data-slot=description]").classes() };
}

/** Reads the background of an alert over another color, which shows through a translucent one. */
function alertBackground(color: Accent, under: Rgb, read: (color: string) => Rgb): Rgb {
  const [background = "", ...others] = alertClasses(color).root.filter((name) => name.startsWith("bg-"));

  // A second class would be the default one, that the application failed to replace.
  expect(others).toEqual([]);

  const variable = /^bg-\((--ui-[\w-]+)\)$/.exec(background)?.[1];

  return variable === undefined
    ? blend(read(`--ui-${color}`), under, shareIn([background], /^bg-\w+\/(\d+)$/))
    : read(variable);
}

/** Reads the background of the card of the pages without a session, where its halo is at its strongest. */
function haloBackground(read: (color: string) => Rgb): Rgb {
  const card = mount(UPageCard, {
    props: { spotlight: true, spotlightColor: "primary" },
    global: { plugins: [ui] },
  });
  const veil = shareIn(card.get("[data-slot=spotlight]").classes(), /^bg-default\/(\d+)$/);

  return blend(read("--ui-bg"), read("--ui-primary"), veil);
}

/** Classes of a button. */
function buttonClasses(color: Accent, variant: "solid" | "soft" | "ghost"): string[] {
  return mount(UButton, { props: { color, variant, label: "Save" } }).classes();
}

/** Reads the variable that a button takes as a color under the pointer, the only one it takes. */
function pressedVariable(classes: readonly string[], property: "bg" | "text"): string {
  const found = classes.filter((name) => name.startsWith(`hover:${property}-`));

  expect(found).toHaveLength(1);

  return /\((--ui-[\w-]+)\)$/.exec(found[0] ?? "")?.[1] ?? "";
}

/** Opacity of the grey of a row under the pointer. */
const HOVERED_ROW = 0.5;

describe.each(THEMES)("colors of the $theme theme", ({ theme, page, elevated, inverted }) => {
  const read = colorReader(theme);

  test.each(ACCENTS)("a text in the color %s can be read on the page and on a pressed row", (name) => {
    const color = read(`--ui-${name}`);

    expect(contrast(color, read(page))).toBeGreaterThanOrEqual(READABLE);
    expect(contrast(color, read(elevated))).toBeGreaterThanOrEqual(READABLE);
  });

  test.each(ACCENTS)("a %s badge can be read", (name) => {
    const color = read(`--ui-${name}`);
    const badge = mount(UBadge, { props: { color: name, variant: "subtle", label: "Open" } });
    const tint = shareIn(badge.classes(), new RegExp(`^bg-${name}/(\\d+)$`));

    expect(contrast(color, blend(color, read(page), tint))).toBeGreaterThanOrEqual(READABLE);
  });

  test.each(ACCENTS)("the description of a %s alert can be read", (name) => {
    const color = read(`--ui-${name}`);
    const background = alertBackground(name, read(page), read);
    const opacity = shareIn(alertClasses(name).description, /^opacity-(\d+)$/);

    expect(contrast(blend(color, background, opacity), background)).toBeGreaterThanOrEqual(READABLE);
  });

  test.each(ACCENTS)("a %s alert can be read under the halo of its card", (name) => {
    const background = alertBackground(name, haloBackground(read), read);

    expect(contrast(read(`--ui-${name}`), background)).toBeGreaterThanOrEqual(READABLE);
  });

  test.each(["primary", "error", "text-muted"])("a text in %s can be read under the halo of its card", (name) => {
    expect(contrast(read(`--ui-${name}`), haloBackground(read))).toBeGreaterThanOrEqual(READABLE);
  });

  test("the selected section and the selected group can be read", async () => {
    setWindowWidth(WIDTHS.large);
    server.use(...shellHandlers());
    const { wrapper } = await mountShellAt(`/groups/${ITALY.id}/balance`);
    const color = read("--ui-primary");

    await vi.waitFor(() => {
      expect(wrapper.find("aside nav a[aria-current=page]").exists()).toBe(true);
      expect(wrapper.find("[data-collapsed] a[data-active]").exists()).toBe(true);
    });

    const section = shareIn(wrapper.get("aside nav a[aria-current=page]").classes(), /^bg-primary\/(\d+)$/);
    const group = shareIn(
      wrapper.get("[data-collapsed] a[data-active]").classes(),
      /^data-active:before:bg-primary\/(\d+)$/,
    );

    expect(contrast(color, blend(color, read(page), section))).toBeGreaterThanOrEqual(READABLE);
    expect(contrast(color, blend(color, read(page), group))).toBeGreaterThanOrEqual(READABLE);
  });

  test.each(ACCENTS)("the text of a solid %s element can be read", (name) => {
    expect(contrast(read(inverted), read(`--ui-${name}`))).toBeGreaterThanOrEqual(READABLE);
  });

  test.each(SECONDARY_TEXTS)("the %s tone can be read on the page and on a pressed row", (name) => {
    const color = read(`--ui-${name}`);

    expect(contrast(color, read(page))).toBeGreaterThanOrEqual(READABLE);
    expect(contrast(color, read(elevated))).toBeGreaterThanOrEqual(READABLE);
  });

  test.each(["owed", "owe"] as const)(
    "an amount in the tone %s can be read on the page and on a pressed row",
    (side) => {
      const color = amountTone(side, theme);

      expect(contrast(color, read(page))).toBeGreaterThanOrEqual(READABLE);
      expect(contrast(color, read(elevated))).toBeGreaterThanOrEqual(READABLE);
    },
  );

  test.each(["primary", "success", "info", "warning", "error"] as const)(
    "a solid %s button can be read under the pointer",
    (name) => {
      const background = read(pressedVariable(buttonClasses(name, "solid"), "bg"));

      expect(contrast(read(inverted), background)).toBeGreaterThanOrEqual(READABLE);
    },
  );

  test("an error button on a tint can be read under the pointer", () => {
    const classes = buttonClasses("error", "soft");
    const color = read("--ui-error");
    const keepsColor = theme === "dark" && classes.includes("dark:hover:text-error");
    const text = keepsColor ? color : read(pressedVariable(classes, "text"));
    const background = blend(color, read(page), shareIn(classes, /^hover:bg-error\/(\d+)$/));

    expect(contrast(text, background)).toBeGreaterThanOrEqual(READABLE);
  });

  test("a warning button without a border can be read under the pointer, in its row", () => {
    const color = read("--ui-warning");
    const row = blend(read(elevated), read(page), HOVERED_ROW);
    const tint = blend(color, row, shareIn(buttonClasses("warning", "ghost"), /^hover:bg-warning\/(\d+)$/));

    expect(contrast(color, tint)).toBeGreaterThanOrEqual(READABLE);
  });
});
