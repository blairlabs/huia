// @vitest-environment node
import { readFileSync } from "node:fs";
import { compile } from "tailwindcss";
import { describe, expect, it } from "vite-plus/test";

const styles = readFileSync(new URL("./styles.css", import.meta.url), "utf8");

describe("Huia colour theme", () => {
  it("removes Tailwind palette utilities while retaining semantic and black/white utilities", async () => {
    const tailwindTheme = readFileSync(
      new URL("../node_modules/tailwindcss/theme.css", import.meta.url),
      "utf8",
    );

    const compiler = await compile(
      `${tailwindTheme}\n${styles.replaceAll(/^@import .*;$/gm, "")}\n@tailwind utilities;`,
    );

    const paletteNames = [
      ...new Set([...tailwindTheme.matchAll(/--color-([a-z]+)-500:/g)].map((match) => match[1])),
    ];

    const css = compiler.build([
      ...paletteNames.map((name) => `bg-${name}-500`),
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
    expect(css).toContain(String.raw`.bg-black\/32`);

    for (const name of paletteNames) {
      expect(css).not.toContain(`.bg-${name}-500`);
      expect(styles).not.toContain(`--color-${name}-`);
    }
  });

  it("keeps the overview hero's dedicated dark colour independent of the theme", () => {
    expect(styles).toContain("--color-hero: var(--hero)");
    expect(styles).toContain("--hero: oklch(14.5% 0 none)");
  });

  it("compiles delayed-reveal, shell-pending, and shell-reveal utilities", async () => {
    const tailwindTheme = readFileSync(
      new URL("../node_modules/tailwindcss/theme.css", import.meta.url),
      "utf8",
    );

    const compiler = await compile(
      `${tailwindTheme}\n${styles.replaceAll(/^@import .*;$/gm, "")}\n@tailwind utilities;`,
    );

    const css = compiler.build(["delayed-reveal", "shell-pending", "shell-reveal"]);

    expect(css).toContain(".delayed-reveal");
    expect(css).toContain(".shell-pending");
    expect(css).toContain(".shell-reveal");
  });
});
