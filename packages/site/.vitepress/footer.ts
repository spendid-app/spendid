import type { DefaultTheme } from "vitepress";
import { lucideSvg } from "./icons.ts";

/** Side of a footer icon, in pixels. */
const FOOTER_ICON_SIZE = 16;

/** A link of the footer: the Lucide icon before it, its text and where it leads in the repository. */
type FooterLink = {
  icon: string;
  text: string;
  path: string;
};

export type FooterTexts = {
  source: string;
  bugs: string;
  contributing: string;
  security: string;
  license: string;
  facts: string;
};

function footerAnchor(repositoryUrl: string, { icon, text, path }: FooterLink): string {
  return `<a href="${repositoryUrl}${path}">${lucideSvg(icon, FOOTER_ICON_SIZE)}${text}</a>`;
}

/** Builds the footer of a locale: the links to the repository, then what to know about the project. */
export function siteFooter(repositoryUrl: string, texts: FooterTexts): DefaultTheme.Footer {
  const links: FooterLink[] = [
    {
      icon: "code",
      text: texts.source,
      path: "",
    },
    {
      icon: "bug",
      text: texts.bugs,
      path: "/issues",
    },
    {
      icon: "git-pull-request",
      text: texts.contributing,
      path: "/blob/main/CONTRIBUTING.md",
    },
    {
      icon: "shield",
      text: texts.security,
      path: "/blob/main/SECURITY.md",
    },
    {
      icon: "scale",
      text: texts.license,
      path: "/blob/main/LICENSE",
    },
  ];
  const anchors = links.map((link) => footerAnchor(repositoryUrl, link)).join("");

  return {
    message: `<span class="footer-links">${anchors}</span>`,
    copyright: texts.facts,
  };
}
