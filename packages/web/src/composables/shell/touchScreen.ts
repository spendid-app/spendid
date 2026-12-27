import { useMediaQuery } from "@vueuse/core";
import type { Ref } from "vue";

/** Whether the main pointer is a finger, on a phone or a tablet: focusing a field then opens a virtual keyboard. */
export function useTouchScreen(): Readonly<Ref<boolean>> {
  return useMediaQuery("(pointer: coarse)");
}
