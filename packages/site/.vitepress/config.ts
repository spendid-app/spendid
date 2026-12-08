import { defineConfig, type DefaultTheme, type LocaleSpecificConfig, type UserConfig } from "vitepress";
import { siteFooter } from "./footer.ts";
import { inlineFeatureIcons } from "./icons.ts";
import { siteNavigation } from "./navigation.ts";

/** Public repository of the project, linked from the navigation bar and the footer. */
const REPOSITORY_URL = "https://github.com/spendid-app/spendid";

/** Path prefixes of the pages of each language: English pages are served from the root. */
const ENGLISH_PREFIX = "/";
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
      ...siteNavigation("en", ENGLISH_PREFIX),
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
      ...siteNavigation("fr", FRENCH_PREFIX),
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
