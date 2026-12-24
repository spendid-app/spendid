import { flushPromises, type DOMWrapper } from "@vue/test-utils";

type Wrapper<Node extends Element> = Omit<DOMWrapper<Node>, "exists">;

/**
 * Types in a field, then presses an element without releasing it, with the events of a browser in their order.
 *
 * The field tells its change as it loses the focus, once the press has started: `setValue` would tell it at once.
 */
export async function typeThenPress(
  field: Wrapper<HTMLInputElement>,
  text: string,
  pressed: Wrapper<Element>,
): Promise<void> {
  field.element.value = text;
  await field.trigger("input");
  await pressed.trigger("pointerdown");
  await leave(field);
}

/**
 * Types in a field, then taps an element up to the press of the mouse that the browser imitates.
 *
 * The finger is lifted first, and the field loses the focus in a later task, once the imitated mouse presses.
 */
export async function typeThenTap(
  field: Wrapper<HTMLInputElement>,
  text: string,
  tapped: Wrapper<Element>,
): Promise<void> {
  field.element.value = text;
  await field.trigger("input");
  await tapped.trigger("pointerdown");
  await tapped.trigger("pointerup");
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
  await tapped.trigger("mousedown");
  await leave(field);
}

/** Takes the focus away from a field whose text changed. */
async function leave(field: Wrapper<HTMLInputElement>): Promise<void> {
  await field.trigger("change");
  await field.trigger("blur");
  await flushPromises();
}
