/** A row to draw: what it shows, and the kind of element that draws it. */
interface SlottedRow {
  id: string;
  kind: string;
}

/**
 * Gives the key of the element that draws each row, in the order of the rows.
 *
 * The element of a row that had the focus, as `hadFocus` tells by its key, is not handed on once that row leaves: a
 * dialog gives the focus back to an element it took it from, even long before, which would then draw another row.
 */
type RowSlots = (rows: readonly SlottedRow[], hadFocus?: (id: string) => boolean) => string[];

/**
 * Hands the elements of a long list from the rows that leave the screen to the rows that come in.
 *
 * A row that stays keeps its element; a row that comes takes the element of a row of the same kind that left, which
 * only its texts then change in. Keyed by the rows themselves, every row that comes would build its element anew,
 * and its buttons and icons with it.
 */
export function createRowSlots(): RowSlots {
  /** The slot of each row drawn last time. */
  let slots = new Map<string, string>();
  let created = 0;

  return (rows, hadFocus) => {
    const shown = new Set(rows.map(({ id }) => id));
    const free = new Map<string, string[]>();

    for (const [id, slot] of slots) {
      if (!shown.has(id) && hadFocus?.(id) !== true) {
        const kind = slot.slice(0, slot.indexOf(":"));
        free.set(kind, [...(free.get(kind) ?? []), slot]);
      }
    }

    const next = new Map<string, string>();
    const keys = rows.map(({ id, kind }) => {
      let slot = slots.get(id) ?? free.get(kind)?.pop();

      if (slot === undefined) {
        slot = `${kind}:${created}`;
        created += 1;
      }

      next.set(id, slot);

      return slot;
    });
    slots = next;

    return keys;
  };
}
