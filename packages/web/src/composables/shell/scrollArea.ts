import { inject, onScopeDispose, provide, shallowRef, watch, type InjectionKey, type ShallowRef } from "vue";
import { registerScrollArea, type ScrollAreaName } from "../../router/scroll";

/** An element that scrolls what it holds, and the element inside it whose size follows that content. */
interface ScrollArea {
  area: Readonly<ShallowRef<HTMLElement | null>>;
  content: Readonly<ShallowRef<HTMLElement | null>>;
}

const SCROLL_AREA: InjectionKey<ScrollArea> = Symbol("scrollArea");

/** Makes an element the one that scrolls the components below, and lets the router scroll it. */
export function provideScrollArea(name: ScrollAreaName, scrollArea: ScrollArea): void {
  provide(SCROLL_AREA, scrollArea);

  let unregister: (() => void) | undefined;
  watch(
    scrollArea.area,
    (element) => {
      unregister?.();
      unregister = element === null ? undefined : registerScrollArea(name, element);
    },
    { flush: "post" },
  );
  onScopeDispose(() => unregister?.());
}

/** The nearest element that scrolls the component, or none outside any. */
export function useScrollArea(): ScrollArea {
  return inject(SCROLL_AREA, () => ({ area: shallowRef(null), content: shallowRef(null) }), true);
}
