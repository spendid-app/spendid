import { useToast } from "@nuxt/ui/composables/useToast";
import { refAutoReset } from "@vueuse/core";
import type { ComputedRef, Ref } from "vue";
import { useI18n } from "vue-i18n";
import { appIcons } from "../../config/icons";
import { qrCodeImage, type QrCodeDrawing } from "../../lib/qrCode";

/** How long a button says that it has copied, in milliseconds. */
const COPIED_DELAY = 1500;

/** Name of the file of a shared QR code. */
const FILE_NAME = "spendid-invitation.png";

const IMAGE_TYPE = "image/png";

/** Copy and share of the image of a QR code, each only where the browser can. */
export interface QrCodeExport {
  readonly canCopy: boolean;
  readonly canShare: boolean;
  readonly copied: Ref<boolean>;
  copy: () => Promise<void>;
  share: (title: string) => Promise<void>;
}

/** Browsers write images to the clipboard only on a secure page, and not all of them do. */
function copiesImages(): boolean {
  return typeof ClipboardItem !== "undefined" && typeof navigator.clipboard?.write === "function";
}

function sharesImages(): boolean {
  return typeof navigator.canShare === "function" && navigator.canShare({ files: [imageFile(new Blob())] });
}

function imageFile(image: Blob): File {
  return new File([image], FILE_NAME, { type: IMAGE_TYPE });
}

/** Copies and shares the image of a QR code, and tells the user when the browser refuses. */
export function useQrCodeExport(drawing: ComputedRef<QrCodeDrawing>): QrCodeExport {
  const { t } = useI18n();
  const toast = useToast();
  const copied = refAutoReset(false, COPIED_DELAY);

  function reportFailure(title: string): void {
    toast.add({ title, color: "error", icon: appIcons.failure });
  }

  async function copy(): Promise<void> {
    try {
      // The pending image keeps the click of the user, which some browsers require to write to the clipboard.
      await navigator.clipboard.write([new ClipboardItem({ [IMAGE_TYPE]: qrCodeImage(drawing.value) })]);
      copied.value = true;
    } catch {
      reportFailure(t("invitation.copyQrFailed"));
    }
  }

  async function share(title: string): Promise<void> {
    try {
      await navigator.share({ title, files: [imageFile(await qrCodeImage(drawing.value))] });
    } catch (error) {
      // The user closed the share sheet: nothing to report.
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        reportFailure(t("invitation.shareQrFailed"));
      }
    }
  }

  return { canCopy: copiesImages(), canShare: sharesImages(), copied, copy, share };
}
