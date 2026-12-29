import ui from "@nuxt/ui/vue-plugin";
import { client, type ServerInfo } from "@spendid/client";
import { mount, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse, type HttpHandler } from "msw";
import { setupServer, type SetupServer } from "msw/node";
import { afterAll, afterEach, beforeAll } from "vitest";
import type { Component } from "vue";
import { createMemoryHistory, type Router } from "vue-router";
import { configureApiClient } from "../../api/client";
import App from "../../App.vue";
import { API_BASE_PATH } from "../../config/api";
import { createAppI18n } from "../../i18n";
import { dataLayer } from "../../plugins/data";
import { localDatabase } from "../../plugins/localDatabase";
import { createAppRouter } from "../../router";
import { loadPages } from "../../router/pages";
import type { LocalDatabase } from "../../sync/database";
import { emptyLocalDatabase } from "./localDatabase";

/** URL of the API that the client of the tests calls, on the origin of the jsdom page. */
export const API_URL = new URL(API_BASE_PATH, window.location.origin).href;

/** Path of the page that each test adds to the router to run its probe component. */
export const PROBE_PATH = "/probe";

configureApiClient(client, window.location.origin);

/** A description of the instance that matches the version of the application. */
export function serverInfo(overrides: Partial<ServerInfo> = {}): ServerInfo {
  return {
    version: import.meta.env.APP_VERSION,
    registration: "open",
    sendsEmails: false,
    pushProviders: ["webpush"],
    limits: {
      participantsPerGroup: 50,
      expensesPerGroup: 10_000,
      categoriesPerGroup: 30,
      photosPerExpense: 3,
      photoBytes: 5_000_000,
    },
    minClientVersion: null,
    ...overrides,
  };
}

/** Answers `GET /v1/server` with the given description. */
export function serverInfoHandler(info: ServerInfo = serverInfo()): HttpHandler {
  return http.get(`${API_URL}/server`, () => HttpResponse.json(info));
}

/** Answers an error body with the given status and code, as the server does. */
export function errorResponse(status: number, code: string): HttpResponse<{ code: string; message: string }> {
  return HttpResponse.json({ code, message: "An error the client never shows." }, { status });
}

/** Answers that a request came after too many others, as the server does. */
export function rateLimitedResponse(retryAfterSeconds: number): HttpResponse<{ code: string; message: string }> {
  const response = errorResponse(429, "rate_limited");
  response.headers.set("retry-after", String(retryAfterSeconds));

  return response;
}

/** Starts the mocked API around the tests of the calling file; each test adds its own handlers. */
export function useMockedApi(): SetupServer {
  const server = setupServer(serverInfoHandler());

  beforeAll(() => {
    server.listen({ onUnhandledFrame: "error" });
  });
  afterEach(() => {
    server.resetHandlers();
  });
  afterAll(() => {
    server.close();
  });

  return server;
}

/** The application mounted on its router, at the probe page, with its local database. */
interface MountedApp {
  wrapper: VueWrapper;
  router: Router;
  database: LocalDatabase;
}

/**
 * Mounts the whole application with a probe page, and opens that page.
 *
 * @param probe - The component of the probe page.
 * @param database - The local database of the application, an empty one by default.
 */
export async function mountAppAt(
  probe: Component,
  database: LocalDatabase = emptyLocalDatabase(),
): Promise<MountedApp> {
  /* As in a browser a moment after the opening: a page that opens later waits for no file. */
  await loadPages();
  const router = createAppRouter(createMemoryHistory());
  router.addRoute({ path: PROBE_PATH, component: probe });
  await router.push(PROBE_PATH);
  const wrapper = mount(App, {
    global: { plugins: [router, dataLayer(router), localDatabase(database), createAppI18n(), ui] },
  });

  return { wrapper, router, database };
}
