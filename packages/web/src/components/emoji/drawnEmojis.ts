import { reactive } from "vue";

/**
 * The icons that the page already drew.
 *
 * The browser keeps the drawing of each one for the life of the page, so drawing it again, in another category or
 * another opening of the picker, costs nothing.
 */
export const drawnEmojis: Set<string> = reactive(new Set<string>());
