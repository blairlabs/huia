// vp migrate: merged .oxlintrc.json (20633c3a75cb3c7e5c22b440adba5f75).
import path from "node:path";
import { configDefaults, defineConfig, lazyPlugins } from "vite-plus";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { nitro } from "nitro/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const config = defineConfig({
  fmt: {
    ignorePatterns: [
      ".agents/**",
      ".claude/**",
      "tools/oxlint/anti-slop/**",
      "pnpm-lock.yaml",
      "**/_generated/**",
      "**/routeTree.gen.ts",
    ],
  },
  lint: {
    plugins: ["react", "typescript", "import", "jsx-a11y", "promise", "vitest", "unicorn", "oxc"],
    categories: {
      correctness: "error",
      suspicious: "warn",
      perf: "warn",
    },
    env: {
      browser: true,
      es2024: true,
      node: true,
    },
    ignorePatterns: [
      "src/routeTree.gen.ts",
      "convex/_generated",
      "dist",
      ".vercel",
      ".output",
      "node_modules",
      ".agents/**",
      ".claude/**",
      "tools/oxlint/anti-slop/**",
    ],
    rules: {
      "oxc/no-accumulating-spread": "error",
      "anti-slop/no-array-filter-map": "error",
      "anti-slop/no-reduce-accumulator-copy": "error",
      "anti-slop/no-chained-type-assertions": "error",
      "anti-slop/no-conditional-empty-object-spread": "error",
      "anti-slop/no-known-value-widening": "error",
      "anti-slop/no-module-mocking": "error",
      "anti-slop/no-object-parameters": "error",
      "anti-slop/no-reflect-apply": "error",
      "anti-slop/no-reflect-get": "error",
      "anti-slop/no-runtime-typeof": [
        "error",
        {
          allowInTypeGuards: true,
        },
      ],
      "anti-slop/no-shape-in-symbol-names": "error",
      "anti-slop/no-unknown-parameters": "error",
      "anti-slop/no-unknown-returns": "error",
      "anti-slop/no-unknown-type-aliases": "error",
      "anti-slop/no-unsafe-dictionary-type": "error",
      "anti-slop/no-widen-then-assert": "error",
      "anti-slop/require-readable-spacing": "error",
      "anti-slop/require-safety-comment-for-type-assertion": "error",
      "lectern/require-suppression-reason": "error",
      "lectern/no-comments": "error",
      "no-unused-vars": "warn",
      "no-underscore-dangle": "off",
      "no-await-in-loop": "off",
      "react/react-in-jsx-scope": "off",
      "react/no-unknown-property": "off",
      "react/refs": "warn",
      "react/set-state-in-effect": "warn",
      "import/no-unassigned-import": [
        "warn",
        {
          allow: ["**/*.css"],
        },
      ],
      "react/purity": "warn",
      "react/immutability": "warn",
      "react/no-unstable-nested-components": "warn",
      "regexp/no-super-linear-backtracking": "error",
      "regexp/no-dupe-disjunctions": "error",
      "regexp/no-unused-capturing-group": "error",
      "typescript/no-floating-promises": "error",
      "typescript/no-misused-promises": [
        "error",
        {
          checksVoidReturn: {
            attributes: false,
          },
        },
      ],
      "typescript/await-thenable": "error",
      "typescript/switch-exhaustiveness-check": [
        "error",
        {
          considerDefaultExhaustiveForUnions: true,
        },
      ],
      "typescript/no-unsafe-type-assertion": "warn",
      "regexp/confusing-quantifier": "warn",
      "regexp/control-character-escape": "error",
      "regexp/match-any": "error",
      "regexp/negation": "error",
      "regexp/no-contradiction-with-assertion": "error",
      "regexp/no-dupe-characters-character-class": "error",
      "regexp/no-empty-alternative": "warn",
      "regexp/no-empty-capturing-group": "error",
      "regexp/no-empty-character-class": "error",
      "regexp/no-empty-group": "error",
      "regexp/no-empty-lookarounds-assertion": "error",
      "regexp/no-empty-string-literal": "error",
      "regexp/no-escape-backspace": "error",
      "regexp/no-extra-lookaround-assertions": "error",
      "regexp/no-invalid-regexp": "error",
      "regexp/no-invisible-character": "error",
      "regexp/no-lazy-ends": "warn",
      "regexp/no-legacy-features": "error",
      "regexp/no-misleading-capturing-group": "error",
      "regexp/no-misleading-unicode-character": "error",
      "regexp/no-missing-g-flag": "error",
      "regexp/no-non-standard-flag": "error",
      "regexp/no-obscure-range": "error",
      "regexp/no-optional-assertion": "error",
      "regexp/no-potentially-useless-backreference": "warn",
      "regexp/no-trivially-nested-assertion": "error",
      "regexp/no-trivially-nested-quantifier": "error",
      "regexp/no-useless-assertions": "error",
      "regexp/no-useless-backreference": "error",
      "regexp/no-useless-character-class": "error",
      "regexp/no-useless-dollar-replacements": "error",
      "regexp/no-useless-escape": "error",
      "regexp/no-useless-flag": "warn",
      "regexp/no-useless-lazy": "error",
      "regexp/no-useless-non-capturing-group": "error",
      "regexp/no-useless-quantifier": "error",
      "regexp/no-useless-range": "error",
      "regexp/no-useless-set-operand": "error",
      "regexp/no-useless-string-literal": "error",
      "regexp/no-useless-two-nums-quantifier": "error",
      "regexp/no-zero-quantifier": "error",
      "regexp/optimal-lookaround-quantifier": "warn",
      "regexp/optimal-quantifier-concatenation": "error",
      "regexp/prefer-character-class": "error",
      "regexp/prefer-d": "error",
      "regexp/prefer-plus-quantifier": "error",
      "regexp/prefer-predefined-assertion": "error",
      "regexp/prefer-question-quantifier": "error",
      "regexp/prefer-range": "error",
      "regexp/prefer-set-operation": "error",
      "regexp/prefer-star-quantifier": "error",
      "regexp/prefer-unicode-codepoint-escapes": "error",
      "regexp/prefer-w": "error",
      "regexp/simplify-set-operations": "error",
      "regexp/sort-flags": "error",
      "regexp/strict": "error",
      "regexp/use-ignore-case": "error",
      "react/rules-of-hooks": "error",
      "typescript/no-explicit-any": "error",
      "typescript/ban-ts-comment": "error",
      "import/no-cycle": "error",
      "typescript/only-throw-error": [
        "error",
        {
          allow: [
            {
              from: "package",
              package: "@tanstack/router-core",
              name: "NotFoundError",
            },
          ],
        },
      ],
      "typescript/no-deprecated": "error",
      "import/no-duplicates": "error",
      eqeqeq: [
        "error",
        "always",
        {
          null: "ignore",
        },
      ],
      "typescript/consistent-type-imports": "error",
      "typescript/prefer-nullish-coalescing": [
        "error",
        {
          ignorePrimitives: {
            string: true,
            boolean: true,
            number: true,
          },
        },
      ],
      "unicorn/prefer-string-replace-all": "error",
      "typescript/require-await": "error",
      "typescript/use-unknown-in-catch-callback-variable": "error",
      "typescript/no-unnecessary-type-assertion": "error",
      "jsx-a11y/no-autofocus": [
        "error",
        {
          ignoreNonDOM: true,
        },
      ],
      "unicorn/no-array-sort": "error",
      "typescript/no-non-null-assertion": "error",
      "typescript/consistent-return": "off",
      "vite-plus/prefer-vite-plus-imports": "error",
    },
    options: {
      typeAware: true,
      typeCheck: true,
    },
    jsPlugins: [
      "@convex-dev/eslint-plugin",
      "@tanstack/eslint-plugin-router",
      "eslint-plugin-react-you-might-not-need-an-effect",
      "eslint-plugin-regexp",
      "./tools/oxlint/lectern.mjs",
      {
        name: "anti-slop",
        specifier: "./tools/oxlint/anti-slop/index.ts",
      },
      {
        name: "vite-plus",
        specifier: "vite-plus/oxlint-plugin",
      },
    ],
    overrides: [
      {
        files: ["convex/**/*.ts"],
        rules: {
          "@convex-dev/no-old-registered-function-syntax": "error",
          "@convex-dev/explicit-table-ids": "error",
          "@convex-dev/require-args-validator": "error",
          "@convex-dev/no-process-env": "error",
          "@convex-dev/no-filter-in-query": "warn",
          "@convex-dev/no-top-of-hour-crons": "warn",
          "@convex-dev/no-schema-import-cycle": "error",
          "@convex-dev/no-duplicate-indexes": "warn",
          "@convex-dev/no-collect-in-query": "warn",
          "@convex-dev/import-wrong-runtime": "warn",
          "@convex-dev/require-access-control": [
            "error",
            {
              pattern:
                "^(require|assertLocalDeployment|isLocalDeployment|getMembership|getCurrent(User|Membership)|get\\w*WithMembership)",
            },
          ],
          "lectern/single-email-path": "error",
          "typescript/no-restricted-types": [
            "error",
            {
              types: {
                "Record<string, unknown>": {
                  message:
                    'Type a ctx.db.patch object as Partial<Doc<"table">>; Record<string, unknown> accepts typos and wrong value types.',
                },
              },
            },
          ],
        },
      },
      {
        files: ["convex/**/*.ts", "convex/**/*.tsx"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  regex: "^\\.\\.?/",
                  message:
                    'Import through a path alias, not a relative path: "@/convex/..." for convex/, "@/shared/..." for shared/.',
                },
              ],
            },
          ],
        },
      },
      {
        files: ["convex/**/*.test.ts"],
        rules: {
          "@convex-dev/no-collect-in-query": "off",
          "@convex-dev/require-access-control": "off",
        },
      },
      {
        files: ["src/routes/**/*.ts", "src/routes/**/*.tsx"],
        rules: {
          "@tanstack/router/route-param-names": "error",
          "@tanstack/router/create-route-property-order": "warn",
          "lectern/route-max-lines": "error",
        },
      },
      {
        files: ["src/**/*.ts", "src/**/*.tsx"],
        rules: {
          "lectern/render-pure": "error",
          "lectern/text-and-row-primitives": "error",
          "react-you-might-not-need-an-effect/no-derived-state": "warn",
          "react-you-might-not-need-an-effect/no-chain-state-updates": "warn",
          "react-you-might-not-need-an-effect/no-event-handler": "warn",
          "react-you-might-not-need-an-effect/no-adjust-state-on-prop-change": "warn",
          "react-you-might-not-need-an-effect/no-reset-all-state-on-prop-change": "warn",
          "react-you-might-not-need-an-effect/no-pass-data-to-parent": "warn",
          "react-you-might-not-need-an-effect/no-pass-live-state-to-parent": "warn",
          "react-you-might-not-need-an-effect/no-external-store-subscription": "warn",
          "react-you-might-not-need-an-effect/no-initialize-state": "warn",
          "no-restricted-globals": [
            "error",
            {
              name: "Intl",
              message: "Format through src/lib/format.ts (APP_LOCALE, shared Intl formatters).",
            },
          ],
          "no-restricted-properties": [
            "error",
            {
              property: "toLocaleString",
              message: "Format through src/lib/format.ts (APP_LOCALE, shared Intl formatters).",
            },
            {
              property: "toLocaleDateString",
              message: "Format through src/lib/format.ts (APP_LOCALE, shared Intl formatters).",
            },
            {
              property: "toLocaleTimeString",
              message: "Format through src/lib/format.ts (APP_LOCALE, shared Intl formatters).",
            },
          ],
          "react/forbid-component-props": [
            "error",
            {
              forbid: [
                {
                  propName: "asChild",
                  message: "Base UI uses render props, not asChild.",
                },
                {
                  propName: "href",
                  disallowedFor: ["Button"],
                  message:
                    "A link styled as a button is <Link className={cn(buttonVariants({}))}>, not <Button>.",
                },
                {
                  propName: "to",
                  disallowedFor: ["Button"],
                  message:
                    "A link styled as a button is <Link className={cn(buttonVariants({}))}>, not <Button>.",
                },
              ],
            },
          ],
          "react/forbid-dom-props": [
            "error",
            {
              forbid: [
                {
                  propName: "asChild",
                  message: "Base UI uses render props, not asChild.",
                },
              ],
            },
          ],
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  group: ["@/convex/**", "!@/convex/_generated/**"],
                  allowTypeImports: true,
                  message:
                    'src/ bundles only server-free code: values come from "@/shared/..." and "@/convex/_generated/..." only. Move the server-free part of this module into shared/, or use "import type".',
                },
                {
                  regex: "^\\.\\.?/",
                  message:
                    'Import through a path alias, not a relative path: "@/..." for src/, "@/convex/..." for convex/, "@/shared/..." for shared/.',
                },
              ],
            },
          ],
        },
      },
      {
        files: [
          "src/components/forms/**/*.ts",
          "src/components/forms/**/*.tsx",
          "src/components/settings/**/*.ts",
          "src/components/settings/**/*.tsx",
          "src/features/**/*-form.ts",
          "src/features/**/*-form.tsx",
          "src/features/printables/unit-*.tsx",
        ],
        rules: {
          "lectern/no-number-coercion": "error",
        },
      },
      {
        files: ["src/lib/format.ts"],
        rules: {
          "no-restricted-globals": "off",
        },
      },
      {
        files: ["src/components/ui/**/*.tsx"],
        rules: {
          "jsx-a11y/prefer-tag-over-role": "off",
          "jsx-a11y/click-events-have-key-events": "off",
          "jsx-a11y/no-noninteractive-element-interactions": "off",
          "jsx-a11y/label-has-associated-control": "off",
          "lectern/text-and-row-primitives": "off",
        },
      },
      {
        files: ["src/features/printables/printables-form-props.ts"],
        rules: {
          "anti-slop/no-unknown-parameters": "off",
        },
      },
      {
        files: ["tools/oxlint/lectern.mjs"],
        rules: {
          "anti-slop/no-runtime-typeof": "off",
        },
      },
      {
        files: ["tools/oxlint/lectern.test.ts"],
        rules: {
          "anti-slop/no-known-value-widening": "off",
          "anti-slop/no-runtime-typeof": "off",
          "anti-slop/no-unknown-parameters": "off",
        },
      },
      {
        files: ["shared/**/*.ts", "shared/**/*.tsx"],
        rules: {
          "lectern/shared-module-purity": "error",
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  regex: "^\\.\\.?/",
                  message:
                    'Import through the path alias, not a relative path: "@/shared/..." for shared/.',
                },
              ],
            },
          ],
        },
      },
    ],
  },
  resolve: {
    tsconfigPaths: true,
    alias: [
      { find: /^@\/convex\//, replacement: `${path.join(import.meta.dirname, "convex")}/` },
      { find: /^@\/shared\//, replacement: `${path.join(import.meta.dirname, "shared")}/` },
      { find: /^@\//, replacement: `${path.join(import.meta.dirname, "src")}/` },
    ],
  },
  plugins: lazyPlugins(() => [tailwindcss(), tanstackStart(), nitro(), viteReact()]),
  test: {
    environment: "edge-runtime",
    exclude: [...configDefaults.exclude, ".claude/worktrees/**"],
  },
});

export default config;
