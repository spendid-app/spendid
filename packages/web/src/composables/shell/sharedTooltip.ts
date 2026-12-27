import { onKeyStroke, useEventListener } from "@vueuse/core";
import { onBeforeUnmount, shallowRef, type ShallowRef } from "vue";
import { ROW_TOOLTIP_DELAYS } from "../../config/expenses";
import { useScrollArea } from "./scrollArea";

/** What a tooltip says, and the element it points at. */
export interface TooltipSubject {
  anchor: Element;
  text: string;
  /** The keys of the shortcut that does the same, to draw after the text. */
  keys?: string[] | undefined;
}

/** The tooltip on screen: what it says, and where its anchor sits in the window. */
interface ShownTooltip {
  /** Changes with each tooltip shown, so that a tooltip that moves to another anchor is placed again. */
  id: number;
  text: string;
  keys: string[];
  place: Record<string, string>;
}

/** Finds what the pointer or the focus points at; `clientX` is missing for the focus. */
type SubjectFinder = (target: Element, clientX: number | undefined) => TooltipSubject | undefined;

interface SharedTooltip {
  shown: ShallowRef<ShownTooltip | undefined>;
  onPointerMove: (event: PointerEvent) => void;
  onFocusIn: (event: FocusEvent) => void;
  hide: () => void;
}

/**
 * One tooltip for every row of a long list, moved over what the pointer rests on.
 *
 * A tooltip component in each cell would make a long list scroll several times slower. It shows after the same delay
 * as the others, at once when another one has just hidden, and hides as soon as the list scrolls.
 */
export function useSharedTooltip(subjectOf: SubjectFinder): SharedTooltip {
  const shown = shallowRef<ShownTooltip>();
  let anchor: Element | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let hiddenAt = Number.NEGATIVE_INFINITY;
  let nextId = 0;

  function show({ anchor: element, text, keys = [] }: TooltipSubject): void {
    const { left, top, width, height } = element.getBoundingClientRect();
    nextId += 1;
    shown.value = {
      id: nextId,
      text,
      keys,
      place: { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` },
    };
  }

  function hide(): void {
    clearTimeout(timer);
    timer = undefined;
    anchor = undefined;

    if (shown.value !== undefined) {
      hiddenAt = performance.now();
      shown.value = undefined;
    }
  }

  function pointAt(subject: TooltipSubject | undefined, immediate: boolean): void {
    if (subject?.anchor === anchor) {
      return;
    }

    const recent = shown.value !== undefined || performance.now() - hiddenAt < ROW_TOOLTIP_DELAYS.skip;
    hide();

    if (subject === undefined) {
      return;
    }

    anchor = subject.anchor;

    if (immediate || recent) {
      show(subject);

      return;
    }

    timer = setTimeout(() => {
      show(subject);
    }, ROW_TOOLTIP_DELAYS.show);
  }

  const { area } = useScrollArea();
  useEventListener(area, "scroll", hide, { passive: true });
  onKeyStroke("Escape", hide);
  onBeforeUnmount(() => {
    clearTimeout(timer);
  });

  return {
    shown,
    onPointerMove: (event) => {
      if (event.pointerType !== "touch" && event.target instanceof Element) {
        pointAt(subjectOf(event.target, event.clientX), false);
      }
    },
    onFocusIn: (event) => {
      if (event.target instanceof Element && event.target.matches(":focus-visible")) {
        pointAt(subjectOf(event.target, undefined), true);
      }
    },
    hide,
  };
}
