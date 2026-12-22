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
