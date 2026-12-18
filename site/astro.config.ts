import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

const repoRoot = path.resolve(import.meta.dirname, "..");

/** Astro configuration for the `huia.app` marketing site with Tailwind CSS and inlined stylesheets. */
export default defineConfig({
  site: "https://huia.app",
  build: { inlineStylesheets: "always" },
  trailingSlash: "ignore",
  vite: {
    plugins: [tailwindcss()],
    server: {
      fs: {
        allow: [repoRoot],
      },
    },
  },
});
