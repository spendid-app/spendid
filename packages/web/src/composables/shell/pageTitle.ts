import { onScopeDispose, watchEffect } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute } from "vue-router";
import { usePageTitleStore, type PageTitleSource } from "../../stores/pageTitle";

/** What separates the parts of the title of a page. */
const TITLE_SEPARATOR = " · ";

/**
 * Names the page after what a component shows, for a route whose title depends on what it loads.
 *
 * @param source - The title, read again when it changes; `undefined` leaves the title to the page under the component.
 */
export function usePageTitle(source: PageTitleSource): void {
  const store = usePageTitleStore();
  store.add(source);
  onScopeDispose(() => {
    store.remove(source);
  });
}

/**
 * Keeps the title of the document on the page that shows, followed by the name of the application.
 *
 * Called once, by the application. The title is that of the route (`titleKey` of its `meta`), or what a component
 * gives with {@link usePageTitle}.
 */
export function useDocumentTitle(): void {
  const { t } = useI18n();
  const route = useRoute();
  const store = usePageTitleStore();

  watchEffect(() => {
    const { titleKey } = route.meta;
    const parts = titleKey === undefined ? (store.parts ?? []) : [t(titleKey)];
    document.title = [...parts, t("app.name")].join(TITLE_SEPARATOR);
  });
}
