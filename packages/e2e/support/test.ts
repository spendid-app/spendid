import { test as base } from "playwright/test";
import type { Browser, BrowserContextOptions, Page } from "playwright/test";
import { Api } from "./api";
import type { NewGroup, ApiGroup } from "./api";
import { PASSWORD } from "./config";
import { readStack } from "./stack";
import type { ServerName } from "./stack";

/** Account of a person of a journey. */
export type Account = {
  readonly name: string;
  readonly email: string;
  readonly password: string;
};

/** Browser of its own, with its cookies, its storage and its address on the network. */
type Device = {
  readonly page: Page;
  /** API with the session of the browser. */
  readonly api: Api;
};

/** Device whose account is signed in. */
export type Person = Device & { readonly account: Account };

/** Group with the identifiers of its participants, by name. */
export type PreparedGroup = ApiGroup & { readonly participants: ReadonlyMap<string, string> };

/** Options of a spec file. */
export type ServerOptions = {
  /** Server that the pages open. */
  serverName: ServerName;
};

type Fixtures = {
  /** Address of the server. */
  origin: string;
  /** Opens another browser on the server, with the same window. */
  openDevice: (options?: BrowserContextOptions) => Promise<Device>;
  /** Opens another browser where a new account is signed in; its page is still empty. */
  newPerson: (name: string) => Promise<Person>;
  /** Alice, signed in on the page of the test, which is still empty. */
  alice: Person;
  /** Errors that no code of the pages caught; the test fails at its end when there are some. */
  pageErrors: string[];
};

function randomAddress(): string {
  const [a = 0, b = 0, c = 0] = crypto.getRandomValues(new Uint8Array(3));

  return `10.${a}.${b}.${c}`;
}

/** Headers that give a browser an address of its own, as the server limits the attempts by address. */
function ownAddress(): Record<string, string> {
  return { "x-forwarded-for": randomAddress() };
}

/**
 * Creates an account nobody else uses.
 *
 * @param name - Display name of the account.
 */
export function newAccount(name: string): Account {
  return { name, email: `${crypto.randomUUID()}@example.org`, password: PASSWORD };
}

function watchErrors(page: Page, errors: string[]): void {
  page.on("pageerror", (error) => errors.push(error.stack ?? error.message));
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) {
      errors.push(message.text());
    }
  });
}

async function openBrowser(browser: Browser, origin: string, options: BrowserContextOptions): Promise<Page> {
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress(), ...options });

  return await context.newPage();
}

/** Test of the journeys, with the servers of the run and several browsers. */
export const test = base.extend<Fixtures & ServerOptions>({
  serverName: ["open", { option: true }],

  origin: async ({ serverName }, use) => {
    await use(readStack().servers[serverName].url);
  },

  baseURL: async ({ origin }, use) => {
    await use(origin);
  },

  // Playwright reads the fixtures that a fixture needs from this pattern: it takes no other parameter.
  // oxlint-disable-next-line no-empty-pattern
  extraHTTPHeaders: async ({}, use) => {
    await use(ownAddress());
  },

  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];

      watchErrors(page, errors);
      await use(errors);
      base.expect(errors, "Errors that no code of the pages caught").toEqual([]);
    },
    { auto: true },
  ],

  openDevice: async ({ browser, origin, pageErrors }, use) => {
    const pages: Page[] = [];

    await use(async (options = {}) => {
      const page = await openBrowser(browser, origin, options);

      pages.push(page);
      watchErrors(page, pageErrors);

      return { page, api: new Api(page, origin) };
    });
    await Promise.all(pages.map(async (page) => await page.context().close()));
  },

  newPerson: async ({ openDevice }, use) => {
    await use(async (name) => {
      const device = await openDevice();
      const account = newAccount(name);

      await device.api.signUp(account);

      return { ...device, account };
    });
  },

  alice: async ({ page, origin }, use) => {
    const api = new Api(page, origin);
    const account = newAccount("Alice");

    await api.signUp(account);
    await use({ page, api, account });
  },
});

/**
 * Creates a group with other participants, who have no account.
 *
 * @param person - Owner of the group, also a participant under the name of the account.
 * @param group - Group to create.
 * @param names - Names of the other participants.
 */
export async function prepareGroup(
  person: Person,
  group: NewGroup,
  names: readonly string[] = ["Bob", "Carol"],
): Promise<PreparedGroup> {
  const created = await person.api.createGroup(group);
  const ids = await person.api.addParticipants(created.id, names);
  const participants = new Map(names.map((name, index) => [name, ids[index] ?? ""]));

  if (created.participantId !== null) {
    participants.set(person.account.name, created.participantId);
  }

  return { ...created, participants };
}

/**
 * Reads the identifier of a participant.
 *
 * @throws {Error} The group was not prepared with this name.
 */
export function participantId(group: PreparedGroup, name: string): string {
  const id = group.participants.get(name);

  if (id === undefined) {
    throw new Error(`The group has no participant named ${name}.`);
  }

  return id;
}

export { expect } from "playwright/test";
