import { describe, expect, it } from "vite-plus/test";
import { publicPageHead, robotsTxt, sitemapXml } from "@/lib/seo";

const APP_URL = "https://huia.example/";

describe("publicPageHead", () => {
  it("emits the title, description, canonical, Open Graph and Twitter tags", () => {
    expect(
      publicPageHead(APP_URL, {
        title: "Quiz Night · Club",
        siteName: "Club",
        description: "Trivia & prizes",
        path: "/events/quiz-night",
        imageUrl: "https://cdn.example/banner.jpg",
        jsonLd: { "@type": "Event", name: "Quiz Night" },
      }),
    ).toMatchInlineSnapshot(`
      {
        "links": [
          {
            "href": "https://huia.example/events/quiz-night",
            "rel": "canonical",
          },
          {
            "href": "https://huia.example/events.rss",
            "rel": "alternate",
            "title": "Club events",
            "type": "application/rss+xml",
          },
        ],
        "meta": [
          {
            "title": "Quiz Night · Club",
          },
          {
            "content": "Quiz Night · Club",
            "property": "og:title",
          },
          {
            "content": "Club",
            "property": "og:site_name",
          },
          {
            "content": "website",
            "property": "og:type",
          },
          {
            "content": "https://huia.example/events/quiz-night",
            "property": "og:url",
          },
          {
            "content": "summary_large_image",
            "name": "twitter:card",
          },
          {
            "content": "Quiz Night · Club",
            "name": "twitter:title",
          },
          {
            "content": "Trivia & prizes",
            "name": "description",
          },
          {
            "content": "Trivia & prizes",
            "property": "og:description",
          },
          {
            "content": "Trivia & prizes",
            "name": "twitter:description",
          },
          {
            "content": "https://cdn.example/banner.jpg",
            "property": "og:image",
          },
          {
            "content": "https://cdn.example/banner.jpg",
            "name": "twitter:image",
          },
          {
            "script:ld+json": {
              "@context": "https://schema.org",
              "@type": "Event",
              "name": "Quiz Night",
            },
          },
        ],
      }
    `);
  });

  it("uses a summary card and omits empty tags without an image or description", () => {
    const head = publicPageHead(APP_URL, {
      title: "Club",
      siteName: "Club",
      description: "",
      path: "/",
      imageUrl: null,
      jsonLd: null,
    });

    expect(head.meta).toContainEqual({ name: "twitter:card", content: "summary" });
    expect(head.meta.some((tag) => "content" in tag && tag.content === "")).toBe(false);
    expect(head.meta.some((tag) => "property" in tag && tag.property === "og:image")).toBe(false);
  });
});

describe("sitemapXml", () => {
  it("lists absolute URLs with their last modified time", () => {
    expect(sitemapXml(APP_URL, [{ path: "/events/quiz", updatedAt: Date.UTC(2026, 10, 1) }]))
      .toMatchInlineSnapshot(`
        "<?xml version="1.0" encoding="UTF-8"?>
        <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <url><loc>https://huia.example/events/quiz</loc><lastmod>2026-11-01T00:00:00.000Z</lastmod></url>
        </urlset>
        "
      `);
  });
});

describe("robotsTxt", () => {
  it("blocks private routes and points at the sitemap", () => {
    expect(robotsTxt(APP_URL)).toMatchInlineSnapshot(`
      "User-agent: *
      Disallow: /dashboard
      Disallow: /t/
      Disallow: /dev/
      Disallow: /auth/

      Sitemap: https://huia.example/sitemap.xml
      "
    `);
  });
});
