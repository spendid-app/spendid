import { defineConfig, type DefaultTheme, type LocaleSpecificConfig, type UserConfig } from "vitepress";
import { siteFooter } from "./footer.ts";
import { inlineFeatureIcons } from "./icons.ts";

/** Public repository of the project, linked from the navigation bar and the footer. */
const REPOSITORY_URL = "https://github.com/spendid-app/spendid";

/** Path prefix of the French pages; English pages are served from the root. */
const FRENCH_PREFIX = "/fr/";

type LocaleConfig = LocaleSpecificConfig<DefaultTheme.Config> & {
  label: string;
  link?: string;
};

type LocalSearchLocales = Record<string, Partial<Omit<DefaultTheme.LocalSearchOptions, "locales">>>;

function englishLocale(): LocaleConfig {
  return {
    label: "English",
    lang: "en",
    description: "Share expenses with your groups: a free, open-source and self-hostable Tricount alternative.",
    themeConfig: {
      nav: [
        {
          text: "Guide",
          link: "/guide/",
        },
        {
          text: "Self-hosting",
          link: "/self-hosting/",
        },
        {
          text: "API",
          link: "/api/reference",
        },
        {
          text: "Development",
          link: "/development/",
        },
      ],
      sidebar: {
        "/guide/": [
          {
            text: "Guide",
            items: [
              {
                text: "Overview",
                link: "/guide/",
              },
            ],
          },
        ],
        "/self-hosting/": [
          {
            text: "Self-hosting",
            items: [
              {
                text: "Overview",
                link: "/self-hosting/",
              },
              {
                text: "Installation",
                link: "/self-hosting/installation",
              },
              {
                text: "Operations",
                link: "/self-hosting/operations",
              },
              {
                text: "Configuration",
                link: "/self-hosting/configuration",
              },
              {
                text: "Reverse proxy",
                link: "/self-hosting/reverse-proxy",
              },
              {
                text: "Backup and restore",
                link: "/self-hosting/backup",
              },
            ],
          },
        ],
        "/api/": [
          {
            text: "API",
            items: [
              {
                text: "Reference",
                link: "/api/reference",
              },
            ],
          },
        ],
        "/development/": [
          {
            text: "Development",
            items: [
              {
                text: "Run the project",
                link: "/development/",
              },
              {
                text: "Architecture",
                link: "/development/architecture",
              },
            ],
          },
        ],
      },
      footer: siteFooter(REPOSITORY_URL, {
        source: "Source code",
        bugs: "Report a bug",
        contributing: "Contribute",
        security: "Security",
        license: "AGPL-3.0-or-later",
        facts: "Free and self-hostable. No advertising, no analytics, no tracking.",
      }),
    },
  };
}

function frenchLocale(): LocaleConfig {
  return {
    label: "Français",
    lang: "fr",
    link: FRENCH_PREFIX,
    description:
      "Partagez les dépenses de vos groupes : une alternative à Tricount libre, open source et auto-hébergeable.",
    themeConfig: {
      nav: [
        {
          text: "Guide",
          link: "/fr/guide/",
        },
        {
          text: "Auto-hébergement",
          link: "/fr/self-hosting/",
        },
        {
          text: "API",
          link: "/fr/api/reference",
        },
        {
          text: "Développement",
          link: "/fr/development/",
        },
      ],
      sidebar: {
        "/fr/guide/": [
          {
            text: "Guide",
            items: [
              {
                text: "Présentation",
                link: "/fr/guide/",
              },
            ],
          },
        ],
        "/fr/self-hosting/": [
          {
            text: "Auto-hébergement",
            items: [
              {
                text: "Présentation",
                link: "/fr/self-hosting/",
              },
              {
                text: "Installation",
                link: "/fr/self-hosting/installation",
              },
              {
                text: "Exploitation",
                link: "/fr/self-hosting/operations",
              },
              {
                text: "Configuration",
                link: "/fr/self-hosting/configuration",
              },
              {
                text: "Reverse proxy",
                link: "/fr/self-hosting/reverse-proxy",
              },
              {
                text: "Sauvegarde et restauration",
                link: "/fr/self-hosting/backup",
              },
            ],
          },
        ],
        "/fr/api/": [
          {
            text: "API",
            items: [
              {
                text: "Référence",
                link: "/fr/api/reference",
              },
            ],
          },
        ],
        "/fr/development/": [
          {
            text: "Développement",
            items: [
              {
                text: "Lancer le projet",
                link: "/fr/development/",
              },
              {
                text: "Architecture",
                link: "/fr/development/architecture",
              },
            ],
          },
        ],
      },
      footer: siteFooter(REPOSITORY_URL, {
        source: "Code source",
        bugs: "Signaler un bug",
        contributing: "Contribuer",
        security: "Sécurité",
        license: "AGPL-3.0-or-later",
        facts: "Libre et auto-hébergeable. Pas de publicité, pas de mesure d'audience, pas de pistage.",
      }),
      outline: {
        label: "Sur cette page",
      },
      docFooter: {
        prev: "Page précédente",
        next: "Page suivante",
      },
      returnToTopLabel: "Retour en haut",
      sidebarMenuLabel: "Menu",
      darkModeSwitchLabel: "Thème",
      lightModeSwitchTitle: "Passer au thème clair",
      darkModeSwitchTitle: "Passer au thème sombre",
      langMenuLabel: "Changer de langue",
      skipToContentLabel: "Aller au contenu",
      notFound: {
        title: "Page introuvable",
        quote: "Cette page n'existe pas ou a été déplacée.",
        linkLabel: "Aller à l'accueil",
        linkText: "Retour à l'accueil",
      },
    },
  };
}

function searchLocales(): LocalSearchLocales {
  return {
    fr: {
      translations: {
        button: {
          buttonText: "Rechercher",
          buttonAriaLabel: "Rechercher",
        },
        modal: {
          displayDetails: "Afficher les détails",
          resetButtonTitle: "Effacer la recherche",
          backButtonTitle: "Fermer la recherche",
          noResultsText: "Aucun résultat pour",
          footer: {
            selectText: "choisir",
            navigateText: "naviguer",
            closeText: "fermer",
          },
        },
      },
    },
  };
}

function siteConfig(): UserConfig<DefaultTheme.Config> {
  return {
    title: "spendid",
    srcDir: "docs",
    // The English pages live in docs/en/ next to docs/fr/, and are served from the root.
    rewrites: {
      "en/:rest*": ":rest*",
    },
    cleanUrls: true,
    lastUpdated: false,
    transformPageData: inlineFeatureIcons,
    locales: {
      root: englishLocale(),
      fr: frenchLocale(),
    },
    themeConfig: {
      socialLinks: [
        {
          icon: "github",
          link: REPOSITORY_URL,
        },
      ],
      search: {
        provider: "local",
        options: {
          locales: searchLocales(),
        },
      },
    },
  };
}

export default defineConfig(siteConfig());
