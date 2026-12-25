type JsonLdValue = string | number | boolean | undefined | JsonLd | readonly JsonLdValue[];

/** Recursive JSON-LD object payload emitted inside a `script:ld+json` head tag. */
export type JsonLd = { readonly [key: string]: JsonLdValue };

/** TanStack Router head `<meta>`, `<title>`, or JSON-LD script entry returned by route `head` loaders. */
export type PageHeadMeta =
  | { readonly title: string }
  | { readonly name: string; readonly content: string }
  | { readonly property: string; readonly content: string }
  | { readonly "script:ld+json": JsonLd };

/** Structured `<meta>` and `<link>` head tags consumed by TanStack Router's `head` hook. */
export type PageHead = {
  readonly meta: PageHeadMeta[];
  readonly links: {
    readonly rel: string;
    readonly href: string;
    readonly type?: string;
    readonly title?: string;
  }[];
};

/** Inputs required to build social, canonical, and Event feed head tags for a Public page or Organisation page. */
export type PublicPageHeadInput = {
  readonly title: string;
  readonly siteName: string;
  readonly description: string;
  readonly path: string;
  readonly imageUrl: string | null;
  readonly jsonLd: JsonLd | null;
};

/** Relative path to the Organisation's RSS Event feed. */
export const EVENT_FEED_PATH = "/events.rss";

/** Permissive CORS headers attached to the public JSON Event feed and schema responses. */
export const PUBLIC_CORS_HEADERS = { "Access-Control-Allow-Origin": "*" } as const;

/** Robots meta entry instructing crawlers not to index or follow private, auth, or preview routes. */
export const NOINDEX_META = { name: "robots", content: "noindex, nofollow" } as const;

/** Joins an application base URL and a leading-slash path, stripping any trailing slash from `appUrl`. */
export function absoluteAppUrl(appUrl: string, path: string): string {
  return `${appUrl.replace(/\/$/, "")}${path}`;
}

/** Builds Open Graph, Twitter Card, canonical, Event feed, and optional JSON-LD head tags for a public page, omitting empty `description`, `imageUrl` and `jsonLd`. */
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

/** URL path and Unix-millisecond modification timestamp for one XML sitemap entry. */
export type SitemapEntry = { readonly path: string; readonly updatedAt: number };

/** Serialises public site paths into an XML sitemap document ending with a newline. */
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

/** Builds the `robots.txt` body disallowing dashboard, Ticket, dev, and auth routes and advertising the absolute `/sitemap.xml`. */
export function robotsTxt(appUrl: string): string {
  return [
    "User-agent: *",
    ...ROBOTS_DISALLOWED_PATHS.map((path) => `Disallow: ${path}`),
    "",
    `Sitemap: ${absoluteAppUrl(appUrl, "/sitemap.xml")}`,
    "",
  ].join("\n");
}
