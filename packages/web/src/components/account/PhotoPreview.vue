<script setup lang="ts">
  import { useTemplateRef, watch } from "vue";
  import { PHOTO_PREVIEW_PIXELS } from "../../config/account";

  interface PhotoPreviewProps {
    /** A framed photo, square, that is not saved yet. */
    file: File;
    alt: string;
  }

  const { file, alt } = defineProps<PhotoPreviewProps>();

  const canvas = useTemplateRef("canvas");

  /*
   * Draws the file.
   *
   * The policy of the served application lets no `blob:` or `data:` address load an image.
   */
  async function draw(element: HTMLCanvasElement, chosen: File): Promise<void> {
    const image = await createImageBitmap(chosen);

    /* Another file may have been chosen in the meantime. */
    if (chosen === file) {
      const context = element.getContext("2d");

      if (context !== null) {
        context.imageSmoothingQuality = "high";
        context.clearRect(0, 0, element.width, element.height);
        context.drawImage(image, 0, 0, element.width, element.height);
      }
    }

    image.close();
  }

  watch(
    [canvas, (): File => file],
    ([element, chosen]) => {
      if (element !== null) {
        void draw(element, chosen);
      }
    },
    { flush: "post" },
  );
</script>

<template>
  <canvas
    ref="canvas"
    :width="PHOTO_PREVIEW_PIXELS"
    :height="PHOTO_PREVIEW_PIXELS"
    :aria-label="alt"
    class="size-full rounded-full bg-elevated"
    role="img"
    data-test="photo-preview"
  />
</template>
