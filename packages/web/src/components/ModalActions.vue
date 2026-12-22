<template>
  <!--
    The actions of a modal, pinned under its scrolling body. The negative offsets undo the padding of that body.
    The margin on top keeps the bar at the bottom of a content shorter than the window.
    The modal sets a bottom scroll padding, so that a focused field stays clear of the bar.
  -->
  <div
    class="sticky -bottom-4 z-10 -mx-4 mt-auto -mb-4 flex items-center justify-end gap-2 border-t border-default bg-default px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6"
  >
    <slot />
  </div>
</template>
