import { flushPromises } from "@vue/test-utils";
import type { Found } from "./screen";

/**
 * Types in a field, then presses an element without releasing it, with the events of a browser in their order.
 *
 * The field tells its change as it loses the focus, once the press has started: `setValue` would tell it at once.
 */
export async function typeThenPress(field: Found<HTMLInputElement>, text: string, pressed: Found): Promise<void> {
  field.element.value = text;
  await field.trigger("input");
  await pressed.trigger("pointerdown");
  await leave(field);
}

/** Takes the focus away from a field whose text changed. */
async function leave(field: Found<HTMLInputElement>): Promise<void> {
  await field.trigger("change");
  await field.trigger("blur");
  await flushPromises();
}
