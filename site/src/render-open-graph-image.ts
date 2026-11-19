import { Resvg } from "@resvg/resvg-js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import satori from "satori";

const WIDTH = 1200;
const HEIGHT = 630;
const DESCRIPTION = "Event registration and ticketing for your organisation.";

const here = path.dirname(fileURLToPath(import.meta.url));
const siteRoot = path.resolve(here, "..");
const repoRoot = path.resolve(siteRoot, "..");
const stylesPath = path.join(repoRoot, "src/styles.css");
const fontPath = path.join(repoRoot, "src/assets/fonts/allo-rond85-latin-wght-normal.woff2");
const screenshotPath = path.join(siteRoot, "src/assets/dashboard.png");
const outputPath = path.join(siteRoot, "public/og.png");

type OpenGraphNode = {
  type: "div" | "img";
  props: {
    style?: Record<string, string | number>;
    children?: string | OpenGraphNode | OpenGraphNode[];
    src?: string;
    width?: number;
    height?: number;
  };
};

function customProperty(css: string, name: string): string {
  const matcher = new RegExp(`(?:^|[\\s{;])--${name}:\\s*([^;]+);`);
  const darkAt = css.indexOf("\n.dark {");
  const darkValue = darkAt >= 0 ? matcher.exec(css.slice(darkAt))?.[1] : undefined;
  const value = (darkValue ?? matcher.exec(css)?.[1])?.replace(/\s+/g, " ").trim();
  if (value === undefined) {
    throw new Error(`Open graph color missing --${name} in src/styles.css`);
  }
  return value;
}

function pngSize(png: Uint8Array): { width: number; height: number } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function openGraphTree(
  css: string,
  screenshot: string,
  imageWidth: number,
  imageHeight: number,
): OpenGraphNode {
  return {
    type: "div",
    props: {
      style: {
        width: `${WIDTH}px`,
        height: `${HEIGHT}px`,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        background: customProperty(css, "background").replace("var(--color-white)", "#fff"),
        color: customProperty(css, "foreground"),
        fontFamily: "Allo",
        justifyContent: "center",
        gap: "48px",
      },
      children: [
        {
          type: "div",
          props: {
            style: {
              width: "390px",
              display: "flex",
              flexDirection: "column",
            },
            children: [
              {
                type: "div",
                props: {
                  style: {
                    fontSize: "74px",
                    letterSpacing: "-0.025em",
                    lineHeight: 1,
                  },
                  children: "Huia",
                },
              },
              {
                type: "div",
                props: {
                  style: {
                    marginTop: "24px",
                    fontSize: "32px",
                    lineHeight: 1.25,
                    color: customProperty(css, "muted-foreground").replace(
                      "var(--color-white)",
                      "#fff",
                    ),
                  },
                  children: DESCRIPTION,
                },
              },
            ],
          },
        },
        {
          type: "img",
          props: {
            src: screenshot,
            width: imageWidth,
            height: imageHeight,
            style: {
              borderRadius: "14px",
            },
          },
        },
      ],
    },
  };
}

export async function renderOpenGraphPng(): Promise<Uint8Array> {
  const [css, screenshot, font] = await Promise.all([
    readFile(stylesPath, "utf8"),
    readFile(screenshotPath),
    readFile(fontPath),
  ]);
  const source = pngSize(screenshot);
  const imageWidth = 620;
  const imageHeight = Math.round((imageWidth / source.width) * source.height);
  const styleErrors: string[] = [];
  const svg = await satori(
    openGraphTree(
      css,
      `data:image/png;base64,${screenshot.toString("base64")}`,
      imageWidth,
      imageHeight,
    ),
    {
      width: WIDTH,
      height: HEIGHT,
      pointScaleFactor: 2,
      fonts: [{ name: "Allo", data: font, weight: 400, style: "normal" }],
      onStyleError(error) {
        styleErrors.push(error.message);
      },
    },
  );

  if (styleErrors.length > 0) {
    throw new Error(`Open graph style rejected: ${styleErrors.join("; ")}`);
  }

  const png = new Resvg(svg).render().asPng();
  const size = pngSize(png);
  if (size.width !== WIDTH || size.height !== HEIGHT) {
    throw new Error(
      `Open graph image is ${size.width} by ${size.height}, not ${WIDTH} by ${HEIGHT}`,
    );
  }
  return png;
}

async function writeOpenGraphPng(): Promise<void> {
  const png = await renderOpenGraphPng();
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, png);
}

const entry = process.argv[1];
if (entry !== undefined && path.resolve(entry) === fileURLToPath(import.meta.url)) {
  writeOpenGraphPng().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "unknown error";
    console.error(`Open graph render failed: ${message}`);
    process.exitCode = 1;
  });
}
