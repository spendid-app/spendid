import type { DOMWrapper, VueWrapper } from "@vue/test-utils";

/** The button that shows or hides the password of a field. */
export function passwordToggleOf(
  root: Pick<VueWrapper, "get">,
  name: string,
): Omit<DOMWrapper<HTMLButtonElement>, "exists"> {
  const inputId = root.get(`input[name="${name}"]`).attributes("id") ?? "";

  return root.get<HTMLButtonElement>(`[data-test="password-visibility"][aria-controls="${inputId}"]`);
}
