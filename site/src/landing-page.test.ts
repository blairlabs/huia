// @vitest-environment node
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CalendarIcon } from "lucide-react";
import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";
import { renderFavicons } from "./render-favicons";
import { renderOpenGraphPng } from "./render-open-graph-image";

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const siteRoot = path.resolve(import.meta.dirname, "..");
const repoRoot = path.resolve(siteRoot, "..");

const webManifestSchema = z.object({
  icons: z.array(
    z.object({
      src: z.string(),
      sizes: z.string(),
      type: z.string(),
      purpose: z.string(),
    }),
  ),
});

function pngDimensions(png: Buffer) {
  expect([...png.subarray(0, 8)]).toEqual(PNG_SIGNATURE);

  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

function extractCalendarGlyphs(svg: string): string[] {
  const glyphs: string[] = [];

  for (const match of svg.matchAll(/<(path|rect)\b[^>]*>/g)) {
    const tag = match[0].replace(/\s*\/>$/, ">").replaceAll(/\s+/g, " ");

    if (!tag.includes('width="24"')) {
      glyphs.push(tag);
    }
  }

  return glyphs;
}

describe("landing page", () => {
  it("renders a 1200 by 630 open graph image", async () => {
    const png = Buffer.from(await renderOpenGraphPng());

    expect(pngDimensions(png)).toEqual({ width: 1200, height: 630 });
  });

  it("keeps app and landing page favicons in sync with the brand icon", async () => {
    const generated = renderFavicons();

    const expectedPngSizes = [
      ["apple-touch-icon.png", 180],
      ["icon-192.png", 192],
      ["icon-512.png", 512],
      ["icon-maskable-512.png", 512],
    ] as const;

    for (const [name, size] of expectedPngSizes) {
      expect(pngDimensions(generated[name])).toEqual({ width: size, height: size });
    }

    const ico = generated["favicon.ico"];

    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBe(3);

    const icoSizes: number[] = [];

    for (let index = 0; index < 3; index += 1) {
      const entryOffset = 6 + index * 16;
      const width = ico.readUInt8(entryOffset);
      const height = ico.readUInt8(entryOffset + 1);
      const bytes = ico.readUInt32LE(entryOffset + 8);
      const offset = ico.readUInt32LE(entryOffset + 12);

      expect(width).toBe(height);
      expect(pngDimensions(ico.subarray(offset, offset + bytes))).toEqual({ width, height });
      icoSizes.push(width);
    }

    expect(icoSizes).toEqual([16, 32, 48]);

    for (const publicDir of [path.join(repoRoot, "public"), path.join(siteRoot, "public")]) {
      for (const [name, content] of Object.entries(generated)) {
        const onDisk = await readFile(path.join(publicDir, name));

        expect(onDisk.equals(content)).toBe(true);
      }

      const manifest = webManifestSchema.parse(
        JSON.parse(await readFile(path.join(publicDir, "manifest.json"), "utf8")),
      );

      expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

      for (const icon of manifest.icons) {
        const iconPath = path.join(publicDir, icon.src.replace(/^\//, ""));
        const bytes = await readFile(iconPath);
        const [width, height] = icon.sizes.split("x").map(Number);

        expect(pngDimensions(bytes)).toEqual({ width, height });
      }
    }
  });

  it("matches the landing page header icon and SVG favicon to the app CalendarIcon", async () => {
    const appCalendarGlyphs = extractCalendarGlyphs(
      renderToStaticMarkup(createElement(CalendarIcon)),
    );

    const faviconSvg = await readFile(path.join(repoRoot, "public/favicon.svg"), "utf8");
    const landingHtml = await readFile(path.join(siteRoot, "src/pages/index.astro"), "utf8");
    const appRoot = await readFile(path.join(repoRoot, "src/routes/__root.tsx"), "utf8");
    const headerBrandMatch = /<header[\s\S]*?<svg[\s\S]*?<\/svg>/.exec(landingHtml);

    expect(headerBrandMatch).not.toBeNull();
    expect(extractCalendarGlyphs(faviconSvg)).toEqual(appCalendarGlyphs);
    expect(extractCalendarGlyphs(headerBrandMatch?.[0] ?? "")).toEqual(appCalendarGlyphs);
    expect(faviconSvg).toContain("prefers-color-scheme: dark");

    for (const source of [landingHtml, appRoot]) {
      expect(source).toContain("/favicon.ico");
      expect(source).toContain("/favicon.svg");
      expect(source).toContain("/apple-touch-icon.png");
      expect(source).toContain("/manifest.json");
      expect(source).toContain("apple-mobile-web-app-title");
    }
  });

  it("opens every external link in a new tab", async () => {
    const landingHtml = await readFile(path.join(siteRoot, "src/pages/index.astro"), "utf8");
    const anchors = landingHtml.match(/<a\b[^>]*>/g) ?? [];

    const externalAnchors = anchors.filter((tag) =>
      /href=\{(?:githubUrl|uoacysEventsUrl|href)\}/.test(tag),
    );

    expect(externalAnchors).toHaveLength(3);

    for (const tag of externalAnchors) {
      expect(tag).toContain('target="_blank"');
      expect(tag).toContain('rel="noopener noreferrer"');
    }
  });
});
