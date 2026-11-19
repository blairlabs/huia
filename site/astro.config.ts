import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

const repoRoot = path.resolve(import.meta.dirname, "..");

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
