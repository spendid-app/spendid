<script setup lang="ts">
  import { parseDate } from "@internationalized/date";
  import UCalendar from "@nuxt/ui/components/Calendar.vue";
  import UInputDate from "@nuxt/ui/components/InputDate.vue";
  import UPopover from "@nuxt/ui/components/Popover.vue";
  import { computed, shallowRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import TooltipButton from "../TooltipButton.vue";

  /**
   * A day typed part by part in the order of the locale, or chosen in a calendar.
   *
   * Its value is the day as the API writes it (`2026-12-05`), empty while a part is missing.
   *
   * Known limit of Reka UI before 2.13, which Nuxt UI pins: a day that the month still on screen does not have, such as
   * the 31st typed while September shows, loses its first digit. It is accepted until Nuxt UI ships a fixed version
   * (#554).
   */
  const date = defineModel<string>({ required: true });

  /** What the day is, which names its parts together for assistive technologies. */
  const { label } = defineProps<{ label: string }>();
  /** A day was chosen in the calendar, which the form does not see as a change of its field. */
  const emit = defineEmits<{ pick: [] }>();

  const { t, locale } = useI18n();
  const open = shallowRef(false);
  const day = computed(() => (date.value === "" ? undefined : parseDate(date.value)));

  /** A part of the date that is typed, as Nuxt UI marks it. */
  const PART = "[data-segment]";
  const FUNCTION_KEY = /^F\d+$/u;

  /**
   * Gives back the keys that a part has no use for, which Reka keeps from everyone.
   *
   * Escape closes a dialog and F5 or Ctrl+R reloads the page. It listens before Reka does, and
   * only to the parts: the button of the calendar keeps its own keys.
   */
  function onKeydown(event: KeyboardEvent): void {
    const { key, ctrlKey, metaKey, altKey } = event;
    const part = event.target as HTMLElement;

    if (!part.matches(PART)) {
      return;
    }

    if (key === "Escape" || FUNCTION_KEY.test(key) || ctrlKey || metaKey || altKey) {
      event.preventDefault = (): void => undefined;
    }
  }

  function write(value: unknown): void {
    date.value = value === undefined || value === null ? "" : String(value);
  }

  function pick(value: unknown): void {
    write(value);
    open.value = false;
    emit("pick");
  }
</script>

<template>
  <UInputDate
    :model-value="day"
    :locale="locale"
    :aria-label="label"
    :ui="{ trailing: 'pe-1' }"
    @update:model-value="write"
    @keydown.capture="onKeydown"
  >
    <template #trailing>
      <UPopover v-model:open="open" :content="{ align: 'end' }">
        <TooltipButton
          type="button"
          :icon="appIcons.openCalendar"
          :tooltip="t('expenseForm.openCalendar')"
          color="neutral"
          variant="link"
          size="sm"
          data-test="open-calendar"
        />
        <template #content>
          <UCalendar
            :model-value="day"
            :locale="locale"
            prevent-deselect
            initial-focus
            class="p-2"
            data-test="calendar"
            @update:model-value="pick"
          />
        </template>
      </UPopover>
    </template>
  </UInputDate>
</template>
