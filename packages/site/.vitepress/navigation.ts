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

/** Pages listed together in the sidebar, under a title. */
type PageGroup = {
  title: Translations;
  pages: [Page, ...Page[]];
};

/** A directory of pages: one entry of the navigation bar, which leads to the first page, and one sidebar. */
type Section = {
  directory: string;
  title: Translations;
  groups: [PageGroup, ...PageGroup[]];
};

const GUIDE: Translations = { en: "Guide", fr: "Guide" };
const API: Translations = { en: "API", fr: "API" };
const DEVELOPMENT: Translations = { en: "Development", fr: "Développement" };
const ROADMAP: Translations = { en: "Roadmap", fr: "Feuille de route" };

const SECTIONS: Section[] = [
  {
    directory: "guide/",
    title: GUIDE,
    groups: [
      {
        title: GUIDE,
        pages: [
          { path: "", text: { en: "First steps", fr: "Premiers pas" } },
          { path: "groups", text: { en: "Groups", fr: "Groupes" } },
          { path: "expenses", text: { en: "Expenses", fr: "Dépenses" } },
          { path: "balances", text: { en: "Balances and reimbursements", fr: "Soldes et remboursements" } },
          { path: "participants", text: { en: "Participants and invitations", fr: "Participants et invitations" } },
          { path: "account", text: { en: "Your account", fr: "Votre compte" } },
        ],
      },
    ],
  },
  {
    directory: "self-hosting/",
    title: { en: "Self-hosting", fr: "Auto-hébergement" },
    groups: [
      {
        title: { en: "Install", fr: "Installer" },
        pages: [
          { path: "", text: { en: "Overview", fr: "Présentation" } },
          { path: "quick-start", text: { en: "Quick start", fr: "Démarrage rapide" } },
          { path: "postgresql", text: { en: "Install with PostgreSQL", fr: "Installer avec PostgreSQL" } },
        ],
      },
      {
        title: { en: "Open to others", fr: "Ouvrir aux autres" },
        pages: [
          { path: "network-access", text: { en: "Network access", fr: "Accès réseau" } },
          { path: "reverse-proxy", text: { en: "Reverse proxy", fr: "Reverse proxy" } },
        ],
      },
      {
        title: { en: "Configure", fr: "Configurer" },
        pages: [
          { path: "configuration", text: { en: "Environment variables", fr: "Variables d'environnement" } },
          { path: "compose-files", text: { en: "Compose files", fr: "Fichiers Compose" } },
        ],
      },
      {
        title: { en: "Day to day", fr: "Au quotidien" },
        pages: [
          { path: "backup", text: { en: "Backup and restore", fr: "Sauvegarde et restauration" } },
          { path: "maintenance", text: { en: "Updates and maintenance", fr: "Mises à jour et maintenance" } },
        ],
      },
    ],
  },
  {
    directory: "api/",
    title: API,
    groups: [{ title: API, pages: [{ path: "reference", text: { en: "Reference", fr: "Référence" } }] }],
  },
  {
    directory: "development/",
    title: DEVELOPMENT,
    groups: [
      {
        title: DEVELOPMENT,
        pages: [
          { path: "", text: { en: "Run the project", fr: "Lancer le projet" } },
          { path: "build-image", text: { en: "Build the image", fr: "Construire l'image" } },
          { path: "architecture", text: { en: "Architecture", fr: "Architecture" } },
        ],
      },
    ],
  },
  {
    directory: "roadmap/",
    title: ROADMAP,
    groups: [{ title: ROADMAP, pages: [{ path: "", text: ROADMAP }] }],
  },
];

function pageItem(sectionRoot: string, page: Page, language: Language): PageLink {
  return { text: page.text[language], link: `${sectionRoot}${page.path}` };
}

/** Builds the navigation bar and the sidebars of a locale whose pages are served under `localeRoot`. */
export function siteNavigation(language: Language, localeRoot: string): Pick<DefaultTheme.Config, "nav" | "sidebar"> {
  const nav: DefaultTheme.NavItem[] = [];
  const sidebar: DefaultTheme.SidebarMulti = {};

  for (const { directory, title, groups } of SECTIONS) {
    const sectionRoot = `${localeRoot}${directory}`;

    nav.push({ text: title[language], link: pageItem(sectionRoot, groups[0].pages[0], language).link });
    sidebar[sectionRoot] = groups.map((group) => ({
      text: group.title[language],
      items: group.pages.map((page) => pageItem(sectionRoot, page, language)),
    }));
  }

  return { nav, sidebar };
}
