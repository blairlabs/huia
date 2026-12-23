// vp migrate: merged .oxlintrc.json (20633c3a75cb3c7e5c22b440adba5f75).
import { tmpdir } from "node:os";
import path from "node:path";
import { configDefaults, defineConfig, lazyPlugins } from "vite-plus";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { nitro } from "nitro/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import cloudflare from "@cloudflare/oxlint-config/vite-plus";
import { strict } from "@effect/tsgo/oxlint-presets";
import type { Reporter, Vitest } from "vite-plus/test/node";

const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN;
const sentryOrg = process.env.SENTRY_ORG;
const sentryProject = process.env.SENTRY_PROJECT;
const sentryRelease = process.env.VITE_SENTRY_RELEASE;
const uploadSourcemaps = Boolean(sentryAuthToken && sentryOrg && sentryProject && sentryRelease);

function sentryPlugins() {
  if (!uploadSourcemaps) return [];

  return sentryVitePlugin({
    authToken: sentryAuthToken,
    org: sentryOrg,
    project: sentryProject,
    url: process.env.SENTRY_URL,
    release: { name: sentryRelease },
    sourcemaps: { delete: true },
    telemetry: false,
  }).map((plugin) =>
    Object.assign(plugin, {
      applyToEnvironment: (environment: { name: string }) => environment.name === "client",
    }),
  );
}

/**
 * How long a test or hook may run. It only has to catch a hang, so it leaves room for a slow machine to load modules inside a test.
 */
const HANG_TIMEOUT_MS = 60_000;

/** Ends a failed run with the command that repeats its test order. Vitest prints the seed only at the start, far above the failures, and reports a run that failed only on an unhandled error as `passed`. */
function shuffleSeedReporter(): Reporter {
  let vitest: Vitest | undefined;

  return {
    onInit(instance) {
      vitest = instance;
    },
    onTestRunEnd(_testModules, unhandledErrors, reason) {
      const failed = reason === "failed" || unhandledErrors.length > 0;
      const seed = vitest?.getSeed();

      if (!failed || seed == null) return;

      vitest?.logger.error(
        `Tests ran in the random order of seed ${seed}. To repeat it: pnpm test --sequence.seed=${seed}\n`,
      );
    },
  };
}

/** A `convexTest` from the package lets a scheduled function run into the next test. */
const noDirectConvexTest = {
  regex: "^convex-test$",
  allowTypeImports: true,
  message:
    'Import convexTest from "@/convex/test/convexTest.testHelper", which ends scheduled functions with their test.',
};

/** Vite+ configuration for formatting, oxlint rules, path aliases, TanStack Start/Nitro/React plugins, and Vitest. */
const config = defineConfig({
  fmt: {
    ignorePatterns: [
      ".agents/**",
      ".repos/**",
      "tools/oxlint/anti-slop/**",
      "pnpm-lock.yaml",
      "**/_generated/**",
      "**/routeTree.gen.ts",
    ],
  },
  lint: {
    extends: [cloudflare, strict],
    plugins: ["react", "typescript", "import", "jsx-a11y", "promise", "vitest", "unicorn", "oxc"],
    categories: {
      correctness: "error",
      suspicious: "error",
      perf: "error",
      pedantic: "error",
    },
    env: cloudflare.env,
    ignorePatterns: [
      ...cloudflare.ignorePatterns,
      "src/routeTree.gen.ts",
      "**/_generated/**",
      "dist",
      ".vercel",
      ".output",
      "node_modules",
      ".agents/**",
      ".repos/**",
      "tools/oxlint/anti-slop/**",
    ],
    rules: {
      "oxc/no-accumulating-spread": "error",
      "quality/no-known-value-widening": "error",
      "anti-slop/no-module-mocking": "error",
      "quality/no-object-parameters": "error",
      "anti-slop/no-runtime-typeof": [
        "error",
        {
          allowInTypeGuards: true,
        },
      ],
      "anti-slop/no-shape-in-symbol-names": "error",
      "anti-slop/no-unknown-parameters": "error",
      "anti-slop/require-readable-spacing": "error",
      "anti-slop/require-safety-comment-for-type-assertion": "error",
      "anti-slop-effect/no-manual-effect-error-tag": "error",
      "anti-slop-effect/no-manual-effect-runtime-in-tests": "error",
      "anti-slop-effect/no-manual-tag-comparison": "error",
      "anti-slop-effect/no-manual-tagged-construction": "error",
      "anti-slop-effect/no-service-constructor-imports": "error",
      "anti-slop-effect/prefer-effect-fn": "error",
      "anti-slop-effect/prefer-effect-match": "error",
      /** effect/http and effect/cli are unstable or experimental, and we use them on purpose. */
      "effecttsgo/unstable-api-usage": "off",
      "effecttsgo/experimental-api-usage": "off",
      /** Off by default in the checker, but on through the categories above. */
      "effecttsgo/strict-effect-provide": "off",
      /** Off by default in the checker. */
      "effecttsgo/any-unknown-in-error-context": "error",
      "effecttsgo/crypto-random-uuid-in-effect": "error",
      "effecttsgo/effect-try-without-catch": "error",
      "effecttsgo/global-console-in-effect": "error",
      "effecttsgo/global-date-in-effect": "error",
      "effecttsgo/global-random": "error",
      "effecttsgo/global-random-in-effect": "error",
      "effecttsgo/global-timers-in-effect": "error",
      "effecttsgo/instance-of-schema": "error",
      "effecttsgo/missing-effect-service-dependency": "error",
      "effecttsgo/process-env-in-effect": "error",
      "effecttsgo/unsafe-effect-type-assertion": "error",
      "huia/require-suppression-reason": "error",
      "huia/no-comments": "error",
      "huia/tagged-error-class": "error",
      "huia/no-convex-error-in-client-or-shared": "error",
      "huia/no-raw-json-parse": "error",
      "huia/single-sdk-adapter": "error",
      "huia/no-mid-stack-process-exit": "error",
      "huia/no-untyped-error-throw": "error",
      "no-unused-vars": "error",
      "no-underscore-dangle": "off",
      "no-await-in-loop": "off",
      "react/react-in-jsx-scope": "off",
      "react/no-unknown-property": "off",
      "react/refs": "error",
      "react/set-state-in-effect": "error",
      "import/no-unassigned-import": [
        "error",
        {
          allow: ["**/*.css"],
        },
      ],
      "react/purity": "error",
      "react/immutability": "error",
      "react/no-unstable-nested-components": "error",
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
          considerDefaultExhaustiveForUnions: false,
        },
      ],
      "typescript/no-unsafe-type-assertion": "error",
      "eslint/no-empty": ["error", { allowEmptyCatch: false }],
      "regexp/confusing-quantifier": "error",
      "regexp/control-character-escape": "error",
      "regexp/match-any": "error",
      "regexp/negation": "error",
      "regexp/no-contradiction-with-assertion": "error",
      "regexp/no-dupe-characters-character-class": "error",
      "regexp/no-empty-alternative": "error",
      "regexp/no-empty-capturing-group": "error",
      "regexp/no-empty-character-class": "error",
      "regexp/no-empty-group": "error",
      "regexp/no-empty-lookarounds-assertion": "error",
      "regexp/no-empty-string-literal": "error",
      "regexp/no-escape-backspace": "error",
      "regexp/no-extra-lookaround-assertions": "error",
      "regexp/no-invalid-regexp": "error",
      "regexp/no-invisible-character": "error",
      "regexp/no-lazy-ends": "error",
      "regexp/no-legacy-features": "error",
      "regexp/no-misleading-capturing-group": "error",
      "regexp/no-misleading-unicode-character": "error",
      "regexp/no-missing-g-flag": "error",
      "regexp/no-non-standard-flag": "error",
      "regexp/no-obscure-range": "error",
      "regexp/no-optional-assertion": "error",
      "regexp/no-potentially-useless-backreference": "error",
      "regexp/no-trivially-nested-assertion": "error",
      "regexp/no-trivially-nested-quantifier": "error",
      "regexp/no-useless-assertions": "error",
      "regexp/no-useless-backreference": "error",
      "regexp/no-useless-character-class": "error",
      "regexp/no-useless-dollar-replacements": "error",
      "regexp/no-useless-escape": "error",
      "regexp/no-useless-flag": "error",
      "regexp/no-useless-lazy": "error",
      "regexp/no-useless-non-capturing-group": "error",
      "regexp/no-useless-quantifier": "error",
      "regexp/no-useless-range": "error",
      "regexp/no-useless-set-operand": "error",
      "regexp/no-useless-string-literal": "error",
      "regexp/no-useless-two-nums-quantifier": "error",
      "regexp/no-zero-quantifier": "error",
      "regexp/optimal-lookaround-quantifier": "error",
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
      "typescript/prefer-readonly-parameter-types": "off",
      "typescript/strict-boolean-expressions": "off",
      "typescript/no-confusing-void-expression": "off",
      "typescript/return-await": ["error", "always"],
      "typescript/strict-void-return": "off",
      "eslint/max-lines": "off",
      "eslint/max-classes-per-file": "off",
      "eslint/max-lines-per-function": "off",
      "eslint/max-depth": "off",
      "eslint/require-await": "off",
      "eslint/require-unicode-regexp": "off",
      "eslint/no-negated-condition": "off",
      "import/max-dependencies": "off",
      "unicorn/no-array-callback-reference": "off",
      "unicorn/no-useless-undefined": "off",
      "unicorn/prefer-number-coercion": "off",
      "unicorn/prefer-top-level-await": "off",
      "unicorn/prefer-math-trunc": "off",
      "unicorn/prefer-code-point": "off",
      "unicorn/no-immediate-mutation": "off",
      "vitest/no-conditional-in-test": "off",
      "react/no-unescaped-entities": "off",
      "eslint/default-param-last": "error",
      "eslint/no-alert": "error",
      "eslint/no-implicit-coercion": "error",
      "eslint/no-multi-assign": "error",
      "eslint/no-nested-ternary": "error",
      "eslint/no-return-assign": "error",
      "eslint/no-sequences": "error",
      "eslint/no-useless-computed-key": "error",
      "eslint/no-var": "error",
      "eslint/object-shorthand": "error",
      "eslint/operator-assignment": "error",
      "eslint/prefer-const": "error",
      "eslint/prefer-exponentiation-operator": "error",
      "eslint/prefer-object-has-own": "error",
      "eslint/prefer-template": "error",
      "eslint/yoda": "error",
      "import/first": "error",
      "import/no-commonjs": "error",
      "import/no-mutable-exports": "error",
      "oxc/no-const-enum": "error",
      "promise/no-nesting": "error",
      "promise/param-names": "error",
      "react/button-has-type": "error",
      "react/jsx-boolean-value": "error",
      "react/jsx-curly-brace-presence": "error",
      "react/jsx-fragments": "error",
      "react/no-clone-element": "error",
      "react/no-danger": "error",
      "react/no-react-children": "error",
      "react/self-closing-comp": "error",
      "typescript/consistent-type-assertions": "error",
      "typescript/consistent-type-exports": "error",
      "typescript/no-empty-object-type": "error",
      "typescript/no-import-type-side-effects": "error",
      "typescript/no-inferrable-types": "error",
      "typescript/no-namespace": "error",
      "typescript/no-require-imports": "error",
      "typescript/prefer-find": "error",
      "typescript/prefer-for-of": "error",
      "typescript/prefer-string-starts-ends-with": "error",
      "unicorn/error-message": "error",
      "unicorn/no-zero-fractions": "error",
      "unicorn/prefer-includes": "error",
      "unicorn/prefer-negative-index": "error",
      "unicorn/prefer-node-protocol": "error",
      "unicorn/prefer-optional-catch-binding": "error",
      "unicorn/prefer-structured-clone": "error",
      "unicorn/throw-new-error": "error",
      "vitest/consistent-test-it": "error",
      "vitest/no-duplicate-hooks": "error",
      "vitest/no-identical-title": "error",
      "vitest/no-test-prefixes": "error",
      "vitest/prefer-to-be": "error",
      "vitest/prefer-to-contain": "error",
      "vitest/prefer-to-have-length": "error",
      "vite-plus/prefer-vite-plus-imports": "error",
      "no-warning-comments": ["error", { terms: ["todo", "fixme", "xxx", "@nocommit"] }],
      /** Style only: oxfmt keeps one-line guard clauses unambiguous, and the autofix would rewrite about 2,600 of them. */
      "eslint/curly": "off",
      /** Style only: T[] is the codebase majority, and Array<T> adds no type safety. */
      "typescript/array-type": "off",
      "import/consistent-type-specifier-style": ["error", "prefer-top-level"],
      /** Digit grouping is deliberate (2_000, 0.003_130_8), and this rule would regroup it. */
      "unicorn/numeric-separators-style": "off",
      /** Scripts and the deploy CLI print with console. The overrides for convex/ and src/ turn this on. */
      "eslint/no-console": "off",
      "unicorn/catch-error-name": ["error", { name: "cause", ignore: ["^defect$"] }],
      /** Its message names no fix, and it exempts *Error classes, so it blocks SDK, DOM and Zod checks without enforcing tagged-error dispatch. */
      "@nkzw/no-instanceof": "off",
      /** import * as React matches the coss UI primitives, and import type * as types a module that loads lazily. */
      "import/no-namespace": "off",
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
      "./tools/oxlint/huia.mjs",
      {
        name: "anti-slop",
        specifier: "./tools/oxlint/anti-slop/index.ts",
      },
      {
        name: "anti-slop-effect",
        specifier: "./tools/oxlint/anti-slop/effect/index.ts",
      },
      {
        name: "vite-plus",
        specifier: "vite-plus/oxlint-plugin",
      },
    ],
    overrides: [
      {
        files: [
          "**/*.ts",
          "**/*.tsx",
          "**/*.mts",
          "**/*.cts",
          "**/*.js",
          "**/*.jsx",
          "**/*.mjs",
          "**/*.cjs",
        ],
        rules: {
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
          "typescript/no-explicit-any": "error",
          "typescript/no-non-null-assertion": "error",
          "typescript/no-unsafe-argument": "error",
          "typescript/no-unsafe-assignment": "error",
          "typescript/no-unsafe-call": "error",
          "typescript/no-unsafe-member-access": "error",
          "typescript/no-unsafe-return": "error",
          "typescript/unbound-method": "error",
          "constructor-super": "error",
          "getter-return": "error",
          "no-class-assign": "error",
          "no-const-assign": "error",
          "no-dupe-class-members": "error",
          "no-dupe-keys": "error",
          "no-func-assign": "error",
          "no-import-assign": "error",
          "no-new-native-nonconstructor": "error",
          "no-obj-calls": "error",
          "no-redeclare": "error",
          "no-setter-return": "error",
          "no-this-before-super": "error",
          "no-unreachable": "error",
          "no-unsafe-negation": "error",
          "no-with": "error",
        },
      },
      {
        files: ["src/**", "convex/**", "shared/**"],
        rules: {
          "huia/no-barrel-file": "error",
        },
      },
      {
        /** The coss components import `cn` from here. */
        files: ["src/lib/utils.ts"],
        rules: {
          "huia/no-barrel-file": "off",
        },
      },
      {
        files: ["convex/**/*.ts"],
        rules: {
          "@convex-dev/no-old-registered-function-syntax": "error",
          "@convex-dev/explicit-table-ids": "error",
          "@convex-dev/require-args-validator": "error",
          "@convex-dev/no-process-env": "error",
          "@convex-dev/no-filter-in-query": "error",
          "@convex-dev/no-top-of-hour-crons": "error",
          "@convex-dev/no-schema-import-cycle": "error",
          "@convex-dev/no-duplicate-indexes": "error",
          "@convex-dev/no-collect-in-query": "error",
          "@convex-dev/import-wrong-runtime": "error",
          "@convex-dev/require-access-control": [
            "error",
            {
              pattern: String.raw`^(require|assertLocalDeployment|isLocalDeployment|getMembership|getCurrent(User|Membership)|get\w*WithMembership)`,
            },
          ],
          "huia/single-email-path": "error",
          "huia/no-raw-convex-functions": "error",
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
          "eslint/no-console": "error",
          "huia/effect-log-fields": "error",
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  regex: String.raw`^\.\.?/`,
                  message:
                    'Import through a path alias, not a relative path: "@/convex/..." for convex/, "@/shared/..." for shared/.',
                },
                noDirectConvexTest,
              ],
            },
          ],
        },
      },
      {
        /** The one place that wraps `convexTest` from the package. */
        files: ["convex/test/convexTest.testHelper.ts"],
        rules: {
          "no-restricted-imports": "off",
        },
      },
      {
        /** The one place that writes to the Convex logs. */
        files: ["convex/lib/log.ts"],
        rules: {
          "eslint/no-console": "off",
        },
      },
      {
        files: ["convex/betterAuth/schema.ts"],
        rules: {
          "@convex-dev/no-duplicate-indexes": "off",
        },
      },
      {
        files: ["convex/betterAuth/oauthGrants.ts"],
        rules: {
          "huia/no-raw-convex-functions": "off",
          "@convex-dev/require-access-control": "off",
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
        files: ["**/*.test.ts", "**/*.test.tsx"],
        rules: {
          "typescript/no-unsafe-assignment": "off",
          "typescript/no-unsafe-member-access": "off",
          "vitest/no-standalone-expect": [
            "error",
            {
              additionalTestBlockFunctions: [
                "it.effect",
                "it.effect.each",
                "it.effect.skipIf",
                "it.effect.runIf",
                "it.live",
                "it.live.each",
                "it.live.skipIf",
                "it.live.runIf",
              ],
            },
          ],
          /** `layer(...)` passes an `it` that provides its services, and shadows the imported one. */
          "eslint/no-shadow": ["error", { allow: ["it"] }],
        },
      },
      {
        /** Runs from before `@effect/vitest`: lower a count as its file moves to `it.effect`, and never raise one. */
        files: [
          "convex/confirmationEmail.test.ts",
          "convex/confirmationResend.test.ts",
          "convex/lib/resend.test.ts",
          "deploy/cli/cli.test.ts",
          "deploy/cli/cloudflare.test.ts",
          "deploy/cli/convex-cli.test.ts",
          "deploy/cli/convex.test.ts",
          "deploy/cli/docker.test.ts",
          "deploy/cli/provider-api.test.ts",
          "deploy/cli/registry.test.ts",
          "scripts/bench-server.test.ts",
          "scripts/emulators/stripe/app.test.ts",
          "scripts/emulators/stripe/http.test.ts",
          "scripts/emulators/stripe/reset.test.ts",
          "scripts/lib/convex.test.ts",
          "scripts/lib/machineLock.test.ts",
          "scripts/lib/ports.test.ts",
          "scripts/screenshots.test.ts",
          "scripts/sync-repos.test.ts",
          "src/features/badges/pdf/generate-pdf.test.ts",
          "src/features/badges/rasterize-image.test.ts",
          "src/features/badges/use-rasterized-logos.test.ts",
        ],
        rules: {
          "anti-slop-effect/no-manual-effect-runtime-in-tests": ["error", { maxOccurrences: 1 }],
        },
      },
      {
        files: [
          "convex/checkouts/stripeWebhook.test.ts",
          "deploy/cli/run.test.ts",
          "scripts/lib/convexCli.test.ts",
          "scripts/lib/convexGeneratedModules.test.ts",
          "scripts/lib/localAuth.test.ts",
          "src/features/mcp/mcp-http-handler.test.ts",
          "src/features/verification/use-verification-code-request.test.ts",
        ],
        rules: {
          "anti-slop-effect/no-manual-effect-runtime-in-tests": ["error", { maxOccurrences: 2 }],
        },
      },
      {
        files: [
          "convex/checkouts/stripe.test.ts",
          "convex/protectedFetch.test.ts",
          "scripts/lib/infisical.test.ts",
          "src/features/badges/badge-layout.test.ts",
          "src/lib/print-pdf.test.ts",
        ],
        rules: {
          "anti-slop-effect/no-manual-effect-runtime-in-tests": ["error", { maxOccurrences: 3 }],
        },
      },
      {
        files: [
          "convex/checkouts/actions.test.ts",
          "deploy/cli/release.test.ts",
          "scripts/lib/runCommand.test.ts",
          "src/features/check-in/qr-decoder-cascade.test.ts",
        ],
        rules: {
          "anti-slop-effect/no-manual-effect-runtime-in-tests": ["error", { maxOccurrences: 4 }],
        },
      },
      {
        files: ["src/**/*.ts", "src/**/*.tsx"],
        rules: {
          "eslint/no-console": "error",
          "huia/effect-log-fields": "error",
          "huia/render-pure": "error",
          "huia/design-token-colors": "error",
          "react/only-export-components": ["error", { allowConstantExport: true }],
          "huia/text-and-row-primitives": "error",
          "huia/no-raw-controls": "error",
          "huia/no-bespoke-styles": "error",
          "huia/ui-library-feedback": "error",
          "huia/icon-alignment": "error",
          "react-you-might-not-need-an-effect/no-derived-state": "error",
          "react-you-might-not-need-an-effect/no-chain-state-updates": "error",
          "react-you-might-not-need-an-effect/no-event-handler": "error",
          "react-you-might-not-need-an-effect/no-adjust-state-on-prop-change": "error",
          "react-you-might-not-need-an-effect/no-reset-all-state-on-prop-change": "error",
          "react-you-might-not-need-an-effect/no-pass-data-to-parent": "error",
          "react-you-might-not-need-an-effect/no-pass-live-state-to-parent": "error",
          "react-you-might-not-need-an-effect/no-external-store-subscription": "error",
          "react-you-might-not-need-an-effect/no-initialize-state": "error",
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
                  regex: String.raw`^\.\.?/`,
                  message:
                    'Import through a path alias, not a relative path: "@/..." for src/, "@/convex/..." for convex/, "@/shared/..." for shared/.',
                },
              ],
            },
          ],
        },
      },
      {
        /** The two places that write to the console: the web server's logs, and React errors in the browser. */
        files: ["src/lib/server-log.ts", "src/lib/error-tracking.ts"],
        rules: {
          "eslint/no-console": "off",
        },
      },
      {
        files: ["src/features/registration/registration-success-page.tsx"],
        rules: {
          "react-you-might-not-need-an-effect/no-event-handler": "off",
        },
      },
      {
        files: ["src/routes/**/*.ts", "src/routes/**/*.tsx"],
        rules: {
          "@tanstack/router/route-param-names": "error",
          "@tanstack/router/create-route-property-order": "error",
          "huia/route-max-lines": "error",
          "react/only-export-components": "off",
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
          "src/features/badges/unit-*.tsx",
        ],
        rules: {
          "huia/no-number-coercion": "error",
        },
      },
      {
        /** HTML requires `<meta charset="utf-8">`; the rule's fix to `utf8` targets Node encodings. */
        files: ["src/routes/__root.tsx"],
        rules: {
          "unicorn/text-encoding-identifier-case": "off",
        },
      },
      {
        files: ["src/lib/format.ts", "src/lib/format.test.ts"],
        rules: {
          "no-restricted-globals": "off",
        },
      },
      {
        files: ["src/components/ui/**/*.tsx"],
        rules: {
          "react/only-export-components": "off",
          "jsx-a11y/prefer-tag-over-role": "off",
          "jsx-a11y/click-events-have-key-events": "off",
          "jsx-a11y/no-noninteractive-element-interactions": "off",
          "jsx-a11y/label-has-associated-control": "off",
          "huia/text-and-row-primitives": "off",
          "huia/no-raw-controls": "off",
          "huia/no-bespoke-styles": "off",
        },
      },
      {
        files: ["src/components/text.tsx", "src/components/text-link.tsx"],
        rules: {
          "huia/no-bespoke-styles": "off",
        },
      },
      {
        files: ["convex/auditLog.ts"],
        rules: {
          "@convex-dev/no-filter-in-query": "off",
        },
      },
      {
        /** Dynamic form input is this file's whole job. Keep this and the two oxlint-plugin exceptions below to their files; do not widen them. */
        files: ["src/features/badges/badges-form-props.ts"],
        rules: {
          "anti-slop/no-unknown-parameters": "off",
        },
      },
      {
        /** The lint plugin inspects untyped AST input by design. */
        files: ["tools/oxlint/huia.mjs"],
        rules: {
          "anti-slop/no-runtime-typeof": "off",
          "typescript/no-unsafe-argument": "off",
          "typescript/no-unsafe-assignment": "off",
          "typescript/no-unsafe-call": "off",
          "typescript/no-unsafe-member-access": "off",
          "typescript/no-unsafe-return": "off",
        },
      },
      {
        files: ["tools/oxlint/huia.test.ts"],
        rules: {
          "quality/no-known-value-widening": "off",
          "anti-slop/no-runtime-typeof": "off",
          "anti-slop/no-unknown-parameters": "off",
        },
      },
      {
        files: ["src/features/mcp/mcp-test-helper.ts", "src/features/mcp/**/*.test.ts"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  regex: String.raw`^\.\.?/`,
                  message:
                    'Import through a path alias, not a relative path: "@/..." for src/, "@/convex/..." for convex/, "@/shared/..." for shared/.',
                },
                noDirectConvexTest,
              ],
            },
          ],
        },
      },
      {
        /** @better-auth/cimd reads `code` on this fetch rejection to classify transient Node network errors; it never reaches Huia code as a typed failure. */
        files: ["convex/lib/oauthClientMetadata.ts"],
        rules: {
          "huia/tagged-error-class": "off",
        },
      },
      {
        files: ["shared/**/*.ts", "shared/**/*.tsx"],
        rules: {
          "huia/shared-module-purity": "error",
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  regex: String.raw`^\.\.?/`,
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
  ssr: { noExternal: ["@convex-dev/better-auth"] },
  server: { watch: { ignored: ["**/.repos/**"] } },
  build: { sourcemap: false },
  environments: uploadSourcemaps ? { client: { build: { sourcemap: "hidden" } } } : {},
  plugins: lazyPlugins(() => [
    tailwindcss(),
    tanstackStart(),
    /** Alchemy sets this while it builds the Cloudflare Worker, whose entry is `src/worker.ts`. */
    ...(process.env.ALCHEMY_CLOUDFLARE_VITE_INJECTED === "1" ? [] : [nitro()]),
    viteReact(),
    ...sentryPlugins(),
  ]),
  test: {
    environment: "edge-runtime",
    env: {
      STRIPE_EMULATOR_STATE_FILE: path.join(tmpdir(), `huia-stripe-emulator-${process.pid}.json`),
    },
    exclude: [...configDefaults.exclude, ".agents/skills/**", ".repos/**"],
    testTimeout: HANG_TIMEOUT_MS,
    hookTimeout: HANG_TIMEOUT_MS,
    sequence: { shuffle: true },
    retry: 0,
    reporters: [...configDefaults.reporters, shuffleSeedReporter()],
  },
});

export default config;
