import { CURRENCY_CODES, isWithdrawnCurrencyCode } from "@spendid/core";
import { computed, toValue, type ComputedRef, type MaybeRefOrGetter } from "vue";
import { useI18n } from "vue-i18n";

/** A currency that a form offers, with its name in the language of the interface. */
interface CurrencyOption {
  value: string;
  label: string;
}

function currencySymbol(code: string, locale: string): string | undefined {
  const format = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: code,
    currencyDisplay: "narrowSymbol",
  });

  return format.formatToParts(0).find((part) => part.type === "currency")?.value;
}

/**
 * The currencies that a group can take, each named in the language of the interface.
 *
 * @param current - The currency the group already has, offered even once withdrawn; none for a new group.
 */
export function useCurrencyOptions(current?: MaybeRefOrGetter<string>): ComputedRef<CurrencyOption[]> {
  const { t, locale } = useI18n();

  /** The name of a currency as it starts a line, with its symbol when it has one of its own. */
  function currencyLabel(code: string, names: Intl.DisplayNames): string {
    const raw = names.of(code) ?? code;
    const name = raw.charAt(0).toLocaleUpperCase(locale.value) + raw.slice(1);
    const symbol = currencySymbol(code, locale.value);

    return symbol === undefined || symbol === code ? name : t("groupForm.currencyOption", { name, symbol });
  }

  return computed(() => {
    const names = new Intl.DisplayNames(locale.value, { type: "currency" });
    const kept = toValue(current);

    return CURRENCY_CODES.filter((code) => code === kept || !isWithdrawnCurrencyCode(code)).map((code) => ({
      value: code,
      label: currencyLabel(code, names),
    }));
  });
}
