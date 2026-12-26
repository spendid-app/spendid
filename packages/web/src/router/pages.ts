import type { Component } from "vue";
import type { Router } from "vue-router";

/** The module of a page or of a layout. */
interface PageModule {
  default: Component;
}

type PageLoader = () => Promise<PageModule>;

/** The file of a page could not be loaded: the network is away, or the server runs a version that has another one. */
export class PageLoadError extends Error {
  /** @param cause - What the browser threw, whose message is its own. */
  constructor(cause: unknown) {
    super("The page could not be loaded.", { cause });
    this.name = "PageLoadError";
  }
}

/** Tells the failure of a loader apart from any other failure of a navigation. */
function onDemand(load: PageLoader): PageLoader {
  return async function loadPage(): Promise<PageModule> {
    try {
      return await load();
    } catch (error) {
      throw new PageLoadError(error);
    }
  };
}

/** The layouts and the pages of the routes, each in a file of its own that the first route to show it loads. */
export const PAGES = {
  shell: onDemand(() => import("../layouts/AppShell.vue")),
  group: onDemand(() => import("../layouts/GroupLayout.vue")),
  home: onDemand(() => import("../pages/HomePage.vue")),
  account: onDemand(() => import("../pages/AccountPage.vue")),
  join: onDemand(() => import("../pages/JoinPage.vue")),
  signIn: onDemand(() => import("../pages/SignInPage.vue")),
  signUp: onDemand(() => import("../pages/SignUpPage.vue")),
  forgotPassword: onDemand(() => import("../pages/ForgotPasswordPage.vue")),
  resetPassword: onDemand(() => import("../pages/ResetPasswordPage.vue")),
  confirmEmail: onDemand(() => import("../pages/ConfirmEmailPage.vue")),
  notFound: onDemand(() => import("../pages/NotFoundPage.vue")),
} satisfies Record<string, PageLoader>;

/**
 * Waits for a navigation, and resolves whether the file of its page could be loaded.
 *
 * A missing file is no failure of what the user did before the page opens, such as signing out or creating a group:
 * `usePageFailures` tells about it, and the caller goes on. Any other error is thrown.
 */
export async function pageLoaded(navigation: Promise<unknown>): Promise<boolean> {
  try {
    await navigation;

    return true;
  } catch (error) {
    if (error instanceof PageLoadError) {
      return false;
    }

    throw error;
  }
}

/** Loads every page that is not loaded yet. A failure is left to the navigation that needs the page. */
export async function loadPages(): Promise<void> {
  await Promise.allSettled(Object.values(PAGES).map(async (load) => await load()));
}

/**
 * Loads every page in the background once the first one shows, and again when the network comes back.
 *
 * A page that was never visited then opens without a network, and after an update of the server took its file away.
 */
export async function preloadPages(router: Router): Promise<void> {
  window.addEventListener("online", () => {
    void loadPages();
  });
  /* A first page that fails to load does not keep the others from it. */
  await Promise.allSettled([router.isReady()]);
  await loadPages();
}
