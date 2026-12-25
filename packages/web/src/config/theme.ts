/** Semantic color of Nuxt UI, which its components name, mapped to a Tailwind palette. */
export type UiColorName = "primary" | "secondary" | "success" | "info" | "warning" | "error" | "neutral";

/**
 * Tailwind palettes behind every semantic color of Nuxt UI.
 *
 * All are listed, the defaults of Nuxt UI included, since the stylesheet of the colors is written from this list at
 * build time: a color missing here would have no value.
 */
export const uiColors = {
  primary: "emerald",
  secondary: "blue",
  success: "green",
  info: "blue",
  warning: "yellow",
  error: "red",
  neutral: "mist",
} as const satisfies Record<UiColorName, string>;

/** Tone of a color in a theme: a shade of its palette, or a CSS color where no shade suits. */
export type UiTone = number | string;

/** Tones of a theme: the main tone of each semantic color, and those of the secondary texts. */
export interface UiThemeTones {
  accents: Readonly<Record<Exclude<UiColorName, "neutral">, UiTone>>;
  /** `muted` is the text of the hints, `dimmed` the lighter one of the placeholders and the day headings. */
  texts: Readonly<Record<"muted" | "dimmed", UiTone>>;
}

/**
 * Tones of the colors in the light and the dark themes.
 *
 * Each reaches a contrast of 4.5 as a text on the page and on the grey of a pressed row. A semantic color also reaches
 * it on a tint of 10% of itself, that of a selected element or a badge, and under the text of a solid button. The light
 * tones are about the lightest that do: a stronger tint needs a darker tone.
 */
export const uiTones = {
  light: {
    accents: {
      primary: 700,
      secondary: "#155bf9",
      success: "#007b34",
      info: "#155bf9",
      warning: "#9f5a00",
      error: "#d10009",
    },
    texts: { muted: "#59686b", dimmed: "#617175" },
  },
  dark: {
    accents: { primary: 400, secondary: 400, success: 400, info: 400, warning: 400, error: 400 },
    texts: { muted: 400, dimmed: "#869498" },
  },
} as const satisfies Record<"light" | "dark", UiThemeTones>;

/**
 * Colors of the buttons under the pointer, where those of Nuxt UI would make their text hard to read.
 *
 * A solid button darkens instead of fading. An error button on a tint darkens its text with the light theme only: with
 * the dark one it would lose contrast. A warning button without a border sits in a row that is grey under the pointer,
 * and takes a lighter tint.
 */
export const uiButton = {
  compoundVariants: [
    { color: "primary", variant: "solid", class: "hover:bg-(--ui-primary-pressed) active:bg-(--ui-primary-pressed)" },
    { color: "success", variant: "solid", class: "hover:bg-(--ui-success-pressed) active:bg-(--ui-success-pressed)" },
    { color: "info", variant: "solid", class: "hover:bg-(--ui-info-pressed) active:bg-(--ui-info-pressed)" },
    { color: "warning", variant: "solid", class: "hover:bg-(--ui-warning-pressed) active:bg-(--ui-warning-pressed)" },
    { color: "error", variant: "solid", class: "hover:bg-(--ui-error-pressed) active:bg-(--ui-error-pressed)" },
    {
      color: "error",
      variant: "soft",
      class:
        "hover:text-(--ui-error-pressed) active:text-(--ui-error-pressed) dark:hover:text-error dark:active:text-error",
    },
    { color: "warning", variant: "ghost", class: "hover:bg-warning/5 active:bg-warning/5" },
  ],
} as const;

/**
 * Alerts whose texts can be read wherever they are.
 *
 * The description is as opaque as the title: faded on the tint of the alert, it could not be read. The tint is opaque
 * too: the halo of the card of the pages without a session would otherwise show through it and take contrast away.
 */
export const uiAlert = {
  slots: { description: "opacity-100" },
  compoundVariants: [
    { color: "primary", variant: "subtle", class: { root: "bg-(--ui-primary-tint)" } },
    { color: "secondary", variant: "subtle", class: { root: "bg-(--ui-secondary-tint)" } },
    { color: "success", variant: "subtle", class: { root: "bg-(--ui-success-tint)" } },
    { color: "info", variant: "subtle", class: { root: "bg-(--ui-info-tint)" } },
    { color: "warning", variant: "subtle", class: { root: "bg-(--ui-warning-tint)" } },
    { color: "error", variant: "subtle", class: { root: "bg-(--ui-error-tint)" } },
  ],
} as const;

/**
 * Buttons of the toasts at their end, under the button that closes them.
 *
 * They reach past the column of the texts, over the width of that button and of the gap before it.
 */
export const uiToast = {
  variants: { orientation: { vertical: { actions: "justify-end -me-7.5" } } },
} as const;

/**
 * Sizes of the menus on a phone, where a finger chooses in them, larger again where the window has room.
 *
 * Shared by the dropdown menus and the context menus, their submenus included.
 */
export const uiMenu = {
  slots: {
    content: "max-md:min-w-44 min-[25rem]:max-md:min-w-56",
    label: "max-md:py-2 min-[25rem]:max-md:gap-2 min-[25rem]:max-md:py-3 min-[25rem]:max-md:text-base",
    item: "max-md:py-2 min-[25rem]:max-md:gap-2 min-[25rem]:max-md:py-3 min-[25rem]:max-md:text-base",
    itemLeadingIcon: "min-[25rem]:max-md:size-6",
    itemTrailingIcon: "min-[25rem]:max-md:size-6",
  },
};
