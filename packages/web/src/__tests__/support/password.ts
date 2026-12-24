import type { VueWrapper } from "@vue/test-utils";
import type { Found } from "../support/screen";

/** The button that shows or hides the password of a field. */
export function passwordToggleOf(root: Pick<VueWrapper, "get">, name: string): Found<HTMLButtonElement> {
  const inputId = root.get(`input[name="${name}"]`).attributes("id") ?? "";

  return root.get<HTMLButtonElement>(`[data-test="password-visibility"][aria-controls="${inputId}"]`);
}
