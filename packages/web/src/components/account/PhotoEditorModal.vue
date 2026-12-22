<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UModal from "@nuxt/ui/components/Modal.vue";
  import USlider from "@nuxt/ui/components/Slider.vue";
  import { shallowRef, useId, useTemplateRef, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { PHOTO_EXPORT_PIXELS, PHOTO_MAX_ZOOM, PHOTO_NUDGE_PIXELS } from "../../config/account";
  import { appIcons } from "../../config/icons";
  import { describedBy } from "../../lib/dialogDescription";
  import {
    drawFrame,
    INITIAL_FRAME,
    movedFrame,
    turnedFrame,
    zoomedFrame,
    type Offset,
    type PhotoFrame,
  } from "../../lib/photoCrop";

  interface PhotoEditorModalProps {
    /** The photo to frame, `undefined` while the dialog is closed. */
    file: File | undefined;
  }

  /** A drag under way: its pointer, and where that one was last. */
  interface Drag {
    pointer: number;
    at: Offset;
  }

  const { file } = defineProps<PhotoEditorModalProps>();
  const emit = defineEmits<{ apply: [photo: File]; close: []; unreadable: [] }>();

  const { t } = useI18n();
  const descriptionId = useId();
  const canvas = useTemplateRef("canvas");
  const image = shallowRef<ImageBitmap | undefined>(undefined);
  const frame = shallowRef<PhotoFrame>(INITIAL_FRAME);
  const drag = shallowRef<Drag | undefined>(undefined);

  async function decode(chosen: File): Promise<void> {
    try {
      const decoded = await createImageBitmap(chosen);

      /* Another file may have been chosen in the meantime. */
      if (chosen === file) {
        image.value = decoded;
      } else {
        decoded.close();
      }
    } catch {
      emit("unreadable");
    }
  }

  watch(
    () => file,
    (chosen) => {
      image.value?.close();
      image.value = undefined;
      frame.value = INITIAL_FRAME;

      if (chosen !== undefined) {
        void decode(chosen);
      }
    },
    { immediate: true },
  );

  watch(
    [canvas, image, frame],
    ([element, decoded, current]) => {
      const context = element?.getContext("2d");

      if (context && decoded !== undefined) {
        drawFrame(context, decoded, current, PHOTO_EXPORT_PIXELS);
      }
    },
    { flush: "post" },
  );

  function move(by: Offset): void {
    if (image.value !== undefined) {
      frame.value = movedFrame(image.value, frame.value, by, PHOTO_EXPORT_PIXELS);
    }
  }

  function zoom(value: number | undefined): void {
    if (image.value !== undefined && value !== undefined) {
      frame.value = zoomedFrame(image.value, frame.value, value, PHOTO_EXPORT_PIXELS);
    }
  }

  function startDrag({ pointerId, clientX, clientY }: PointerEvent): void {
    /* The drag goes on when the pointer leaves the round. */
    canvas.value?.setPointerCapture(pointerId);
    drag.value = { pointer: pointerId, at: { x: clientX, y: clientY } };
  }

  function dragTo({ pointerId, clientX, clientY }: PointerEvent): void {
    const last = drag.value;
    const element = canvas.value;

    if (last?.pointer !== pointerId || element === null) {
      return;
    }

    /* The canvas shows smaller than it is: a move on the screen is a larger one on it. */
    const ratio = PHOTO_EXPORT_PIXELS / element.clientWidth;
    move({ x: (clientX - last.at.x) * ratio, y: (clientY - last.at.y) * ratio });
    drag.value = { pointer: pointerId, at: { x: clientX, y: clientY } };
  }

  function endDrag(): void {
    drag.value = undefined;
  }

  function apply(): void {
    canvas.value?.toBlob((blob) => {
      if (blob !== null) {
        emit("apply", new File([blob], "photo.png", { type: blob.type }));
      }
    }, "image/png");
  }

  function onOpenChange(next: boolean): void {
    if (!next) {
      emit("close");
    }
  }
</script>

<template>
  <UModal
    :open="file !== undefined"
    :title="t('account.editor.title')"
    :content="describedBy(descriptionId)"
    @update:open="onOpenChange"
  >
    <template #body>
      <div class="flex flex-col items-center gap-4">
        <p :id="descriptionId" class="text-sm text-muted">{{ t("account.editor.description") }}</p>
        <canvas
          ref="canvas"
          :width="PHOTO_EXPORT_PIXELS"
          :height="PHOTO_EXPORT_PIXELS"
          :aria-label="t('account.editor.preview')"
          class="aspect-square w-full max-w-72 cursor-grab touch-none rounded-full bg-elevated active:cursor-grabbing"
          role="img"
          tabindex="0"
          data-test="photo-editor"
          @pointerdown="startDrag"
          @pointermove="dragTo"
          @pointerup="endDrag"
          @pointercancel="endDrag"
          @keydown.left.prevent="move({ x: -PHOTO_NUDGE_PIXELS, y: 0 })"
          @keydown.right.prevent="move({ x: PHOTO_NUDGE_PIXELS, y: 0 })"
          @keydown.up.prevent="move({ x: 0, y: -PHOTO_NUDGE_PIXELS })"
          @keydown.down.prevent="move({ x: 0, y: PHOTO_NUDGE_PIXELS })"
        />
        <UFormField :label="t('account.editor.zoom')" class="w-full">
          <USlider
            :model-value="frame.zoom"
            :min="1"
            :max="PHOTO_MAX_ZOOM"
            :step="0.01"
            :aria-label="t('account.editor.zoom')"
            @update:model-value="zoom"
          />
        </UFormField>
        <div class="flex flex-wrap justify-center gap-2">
          <UButton
            :icon="appIcons.rotateLeft"
            :label="t('account.editor.rotateLeft')"
            color="neutral"
            variant="outline"
            data-test="rotate-left"
            @click="frame = turnedFrame(frame, -1)"
          />
          <UButton
            :icon="appIcons.rotateRight"
            :label="t('account.editor.rotateRight')"
            color="neutral"
            variant="outline"
            data-test="rotate-right"
            @click="frame = turnedFrame(frame, 1)"
          />
        </div>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton
          :icon="appIcons.cancel"
          :label="t('settings.cancel')"
          color="neutral"
          variant="outline"
          data-test="cancel-framing"
          @click="emit('close')"
        />
        <UButton
          :icon="appIcons.applyPhoto"
          :label="t('account.editor.apply')"
          :disabled="image === undefined"
          data-test="apply-photo"
          @click="apply"
        />
      </div>
    </template>
  </UModal>
</template>
