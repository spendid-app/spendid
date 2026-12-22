import type { BadgeProps } from "@nuxt/ui";
import { computed, type ComputedRef } from "vue";
import { useI18n } from "vue-i18n";
import { useServerInfo, type SignUpMode } from "../../queries/serverInfo";

/** Something the instance offers or not, shown as a badge. */
export interface Capability {
  label: string;
  status: string;
  color: BadgeProps["color"];
}

const SIGN_UP_COLORS: Record<SignUpMode, BadgeProps["color"]> = {
  open: "success",
  invite: "warning",
  closed: "error",
};

/** What the instance says about sign-up and e-mails, empty until its description is read. */
export function useServerCapabilities(): ComputedRef<Capability[]> {
  const { t } = useI18n();
  const { signUpMode, sendsEmails } = useServerInfo();

  return computed(() => {
    if (signUpMode.value === undefined || sendsEmails.value === undefined) {
      return [];
    }

    return [
      {
        label: t("auth.instance.registration"),
        status: t(`auth.instance.status.${signUpMode.value}`),
        color: SIGN_UP_COLORS[signUpMode.value],
      },
      {
        label: t("auth.instance.emails"),
        status: t(`auth.instance.status.${sendsEmails.value ? "enabled" : "disabled"}`),
        color: sendsEmails.value ? "success" : "warning",
      },
    ];
  });
}
