import { refAutoReset } from "@vueuse/core";
import type { Ref } from "vue";
import { COPIED_DELAY } from "../../config/groups";

/** Copy of the link that a field shows. */
export interface LinkCopy {
  readonly copied: Ref<boolean>;
  copy: () => Promise<void>;
}

/** Writes a text to the clipboard: false where the page is not secure (plain HTTP) or the browser refuses. */
async function writeToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);

    return true;
  } catch {
    return false;
  }
}

/**
 * Copies the selected text of a field, the only copy that a page over plain HTTP has.
 *
 * The field is the one on screen: a dialog takes the focus back from a field created outside of it, and the browser
 * then copies nothing.
 */
function copySelectionOf(field: HTMLInputElement): boolean {
  field.focus();
  field.select();

  return document.execCommand("copy");
}

/** Copies the link of a field. When the browser refuses, the link stays selected for the user to copy it. */
export function useLinkCopy(field: () => HTMLInputElement | null | undefined): LinkCopy {
  const copied = refAutoReset(false, COPIED_DELAY);

  async function copy(): Promise<void> {
    const input = field();

    if (input) {
      copied.value = (await writeToClipboard(input.value)) || copySelectionOf(input);
    }
  }

  return { copied, copy };
}
