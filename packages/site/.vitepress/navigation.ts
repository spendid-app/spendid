import type { DefaultTheme } from "vitepress";

type Language = "en" | "fr";

type Translations = Record<Language, string>;

/** A page of the sidebar; its path is relative to the directory of its section. */
type Page = {
  path: string;
  text: Translations;
};

type PageLink = {
  text: string;
  link: string;
};

/** A directory of pages: one entry of the navigation bar, which leads to the first page, and one sidebar. */
type Section = {
  directory: string;
  title: Translations;
  pages: [Page, ...Page[]];
};

const OVERVIEW: Translations = { en: "Overview", fr: "Présentation" };

const SECTIONS: Section[] = [
  {
    directory: "guide/",
    title: { en: "Guide", fr: "Guide" },
    pages: [
      { path: "", text: { en: "First steps", fr: "Premiers pas" } },
      { path: "groups", text: { en: "Groups", fr: "Groupes" } },
      { path: "expenses", text: { en: "Expenses", fr: "Dépenses" } },
      { path: "balances", text: { en: "Balances and reimbursements", fr: "Soldes et remboursements" } },
      { path: "participants", text: { en: "Participants and invitations", fr: "Participants et invitations" } },
      { path: "account", text: { en: "Your account", fr: "Votre compte" } },
    ],
  },
  {
    directory: "self-hosting/",
    title: { en: "Self-hosting", fr: "Auto-hébergement" },
    pages: [
      { path: "", text: OVERVIEW },
      { path: "quick-start", text: { en: "Quick start", fr: "Démarrage rapide" } },
      { path: "postgresql", text: { en: "Install with PostgreSQL", fr: "Installer avec PostgreSQL" } },
      { path: "network-access", text: { en: "Network access", fr: "Accès réseau" } },
      { path: "operations", text: { en: "Operations", fr: "Exploitation" } },
      { path: "configuration", text: { en: "Configuration", fr: "Configuration" } },
      { path: "compose-files", text: { en: "Compose files", fr: "Fichiers Compose" } },
      { path: "reverse-proxy", text: { en: "Reverse proxy", fr: "Reverse proxy" } },
      { path: "backup", text: { en: "Backup and restore", fr: "Sauvegarde et restauration" } },
    ],
  },
  {
    directory: "api/",
    title: { en: "API", fr: "API" },
    pages: [{ path: "reference", text: { en: "Reference", fr: "Référence" } }],
  },
  {
    directory: "development/",
    title: { en: "Development", fr: "Développement" },
    pages: [
      { path: "", text: { en: "Run the project", fr: "Lancer le projet" } },
      { path: "build-image", text: { en: "Build the image", fr: "Construire l'image" } },
      { path: "architecture", text: { en: "Architecture", fr: "Architecture" } },
    ],
  },
];

function pageItem(sectionRoot: string, page: Page, language: Language): PageLink {
  return { text: page.text[language], link: `${sectionRoot}${page.path}` };
}

/** Builds the navigation bar and the sidebars of a locale whose pages are served under `localeRoot`. */
export function siteNavigation(language: Language, localeRoot: string): Pick<DefaultTheme.Config, "nav" | "sidebar"> {
  const nav: DefaultTheme.NavItem[] = [];
  const sidebar: DefaultTheme.SidebarMulti = {};

  for (const { directory, title, pages } of SECTIONS) {
    const sectionRoot = `${localeRoot}${directory}`;

    nav.push({ text: title[language], link: pageItem(sectionRoot, pages[0], language).link });
    sidebar[sectionRoot] = [
      { text: title[language], items: pages.map((page) => pageItem(sectionRoot, page, language)) },
    ];
  }

  return { nav, sidebar };
}
