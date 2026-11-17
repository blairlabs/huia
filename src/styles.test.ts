// @vitest-environment node
import { readFileSync } from "node:fs";
import { compile } from "tailwindcss";
import { describe, expect, it } from "vite-plus/test";

const styles = readFileSync(new URL("./styles.css", import.meta.url), "utf8");

const palette =
  /--color-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+/;

describe("Lectern colour theme", () => {
  it("removes Tailwind palette utilities while retaining semantic and black/white utilities", async () => {
    const tailwindTheme = readFileSync(
      new URL("../node_modules/tailwindcss/theme.css", import.meta.url),
      "utf8",
    );

    const compiler = await compile(
      `${tailwindTheme}\n${styles.replaceAll(/^@import .*;$/gm, "")}\n@tailwind utilities;`,
    );

    const css = compiler.build([
      "bg-red-500",
      "text-neutral-800",
      "bg-hero",
      "bg-background",
      "text-white",
      "bg-black/32",
    ]);

    expect(css).not.toContain(".bg-red-500");
    expect(css).not.toContain(".text-neutral-800");
    expect(css).toContain(".bg-hero");
    expect(css).toContain(".bg-background");
    expect(css).toContain(".text-white");
    expect(css).toContain(".bg-black\\/32");
    expect(styles).not.toMatch(palette);
  });

  it("keeps the overview hero's dedicated dark colour independent of the theme", () => {
    expect(styles).toContain("--color-hero: var(--hero)");
    expect(styles).toContain("--hero: oklch(14.5% 0 none)");
  });
});
