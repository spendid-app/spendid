import type { ModalProps } from "@nuxt/ui";

/** The attributes of the content of a modal, with the one that names the element describing it. */
interface DescribedContent extends NonNullable<ModalProps["content"]> {
  "aria-describedby": string;
}

/** Names the element of the body that describes a modal, whose header holds its title only. */
export function describedBy(descriptionId: string): DescribedContent {
  return { "aria-describedby": descriptionId };
}
