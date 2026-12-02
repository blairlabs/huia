type JsonLdValue = string | number | boolean | undefined | JsonLd | readonly JsonLdValue[];

export type JsonLd = { readonly [key: string]: JsonLdValue };

export type PageHeadMeta =
  | { readonly title: string }
  | { readonly name: string; readonly content: string }
  | { readonly property: string; readonly content: string }
  | { readonly "script:ld+json": JsonLd };

export type PageHead = {
  readonly meta: PageHeadMeta[];
  readonly links: {
    readonly rel: string;
    readonly href: string;
    readonly type?: string;
    readonly title?: string;
  }[];
};

export type PublicPageHeadInput = {
  readonly title: string;
  readonly siteName: string;
  readonly description: string;
  readonly path: string;
  readonly imageUrl: string | null;
  readonly jsonLd: JsonLd | null;
};

export const EVENT_FEED_PATH = "/events.rss";

export const PUBLIC_CORS_HEADERS = { "Access-Control-Allow-Origin": "*" } as const;

export const NOINDEX_META = { name: "robots", content: "noindex, nofollow" } as const;

export function absoluteAppUrl(appUrl: string, path: string): string {
  return `${appUrl.replace(/\/$/, "")}${path}`;
}

export function publicPageHead(appUrl: string, input: PublicPageHeadInput): PageHead {
  const url = absoluteAppUrl(appUrl, input.path);

  const meta: PageHeadMeta[] = [
    { title: input.title },
    { property: "og:title", content: input.title },
    { property: "og:site_name", content: input.siteName },
    { property: "og:type", content: "website" },
    { property: "og:url", content: url },
    { name: "twitter:card", content: input.imageUrl ? "summary_large_image" : "summary" },
    { name: "twitter:title", content: input.title },
  ];

  if (input.description) {
    meta.push(
      { name: "description", content: input.description },
      { property: "og:description", content: input.description },
      { name: "twitter:description", content: input.description },
    );
  }

  if (input.imageUrl) {
    meta.push(
      { property: "og:image", content: input.imageUrl },
      { name: "twitter:image", content: input.imageUrl },
    );
  }

  if (input.jsonLd)
    meta.push({ "script:ld+json": { "@context": "https://schema.org", ...input.jsonLd } });

  return {
    meta,
    links: [
      { rel: "canonical", href: url },
      {
        rel: "alternate",
        type: "application/rss+xml",
        title: `${input.siteName} events`,
        href: absoluteAppUrl(appUrl, EVENT_FEED_PATH),
      },
    ],
  };
}

export type SitemapEntry = { readonly path: string; readonly updatedAt: number };

export function sitemapXml(appUrl: string, entries: readonly SitemapEntry[]): string {
  const urls = entries.map(
    (entry) =>
      `<url><loc>${absoluteAppUrl(appUrl, entry.path)}</loc><lastmod>${new Date(entry.updatedAt).toISOString()}</lastmod></url>`,
  );

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    "</urlset>",
    "",
  ].join("\n");
}

const ROBOTS_DISALLOWED_PATHS = ["/dashboard", "/t/", "/dev/", "/auth/"];

export function robotsTxt(appUrl: string): string {
  return [
    "User-agent: *",
    ...ROBOTS_DISALLOWED_PATHS.map((path) => `Disallow: ${path}`),
    "",
    `Sitemap: ${absoluteAppUrl(appUrl, "/sitemap.xml")}`,
    "",
  ].join("\n");
}
