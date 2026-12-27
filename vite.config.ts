// vp migrate: merged .oxlintrc.json (20633c3a75cb3c7e5c22b440adba5f75).
import { tmpdir } from "node:os";
import path from "node:path";
import { configDefaults, defineConfig, lazyPlugins } from "vite-plus";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import cloudflare from "@cloudflare/oxlint-config/vite-plus";
import { strict } from "@effect/tsgo/oxlint-presets";
import type { Reporter, Vitest } from "vite-plus/test/node";
import { testMaxWorkers } from "./scripts/lib/testWorkers.ts";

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

      const shard = vitest?.config.shard;
      const shardFlag = shard ? ` --shard=${shard.index}/${shard.count}` : "";

      vitest?.logger.error(
        `Tests ran in the random order of seed ${seed}. To repeat it: pnpm test --sequence.seed=${seed}${shardFlag}\n`,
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

/** Relative imports in `convex/`, which must use a path alias. */
const noRelativeImportInConvex = {
  regex: String.raw`^\.\.?/`,
  message:
    'Import through a path alias, not a relative path: "@/convex/..." for convex/, "@/shared/..." for shared/.',
};

/** Value imports from the `effect` root, which adds the whole library to a Convex function's bundle and slows its cold calls. */
const noEffectRootImport = {
  regex: "^effect$",
  allowTypeImports: true,
  message:
    'Import each module by path: `import * as Result from "effect/Result"`. The "effect" root adds the whole library to a Convex function, which slows its cold calls.',
};

/** `asId` casts a string to an `Id` without checking it, which only Convex tests may do. */
const noUncheckedIdInConvex = {
  regex: String.raw`^@/shared/ids(?:\.ts)?$`,
  message:
    'asId skips id validation. Validate the argument with v.id("table"), or check a string that arrives another way with ctx.db.normalizeId("table", value).',
};

/** Sends `src/` code that formats dates or numbers to the shared formatters. */
const formatThroughFormatModule =
  "Format through src/lib/format.ts (APP_LOCALE, shared Intl formatters).";

/** Base UI composes through render props. */
const noAsChild = { propName: "asChild", message: "Base UI uses render props, not asChild." };

/** Relative imports in `src/`, which must use a path alias. */
const noRelativeImportInSrc = {
  regex: String.raw`^\.\.?/`,
  message:
    'Import through a path alias, not a relative path: "@/..." for src/, "@/convex/..." for convex/, "@/shared/..." for shared/.',
};

/** Raw elements that a coss primitive in src/components/ui replaces, each with the component to use. */
const rawControls = Object.entries({
  button: "<Button> from @/components/ui/button, or buttonVariants on a link",
  input: "<Input>, <Checkbox>, <Switch>, <RadioGroup> or <NumberField> from @/components/ui",
  select: "<Select> from @/components/ui/select",
  textarea: "<Textarea> from @/components/ui/textarea",
  label: "<Label> from @/components/ui/label",
  table: "<Table> from @/components/ui/table",
  thead: "<TableHeader> from @/components/ui/table",
  tbody: "<TableBody> from @/components/ui/table",
  tfoot: "<TableFooter> from @/components/ui/table",
  tr: "<TableRow> from @/components/ui/table",
  th: "<TableHead> from @/components/ui/table",
  td: "<TableCell> from @/components/ui/table",
  caption: "<TableCaption> from @/components/ui/table",
  dialog: "<Dialog> or <AlertDialog> from @/components/ui",
  details: "<Accordion> from @/components/ui/accordion",
  summary: "<AccordionTrigger> from @/components/ui/accordion",
  progress: "<Progress> from @/components/ui/progress",
  meter: "<Meter> from @/components/ui/meter",
  hr: "<Separator> from @/components/ui/separator",
  kbd: "<Kbd> from @/components/ui/kbd",
}).map(([element, replacement]) => ({
  element,
  message: `Replace the raw <${element}> with ${replacement}. If src/components/ui lacks the primitive, add it from coss with \`pnpm dlx shadcn@latest add @coss/<name>\` rather than styling the element by hand.`,
}));

/** Files Fast Refresh leaves alone: packages, and the PDF documents, which run in a worker where its code fails for want of a `window`. */
const noFastRefresh = [/\/node_modules\//, /\/src\/features\/[^/]+\/pdf\//];

/** Vite+ configuration for formatting, oxlint rules, path aliases, TanStack Start/React plugins, and Vitest. */
const config = defineConfig({
  fmt: {
    ignorePatterns: [
      ".agents/**",
      ".claude/skills/**",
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
      "node_modules",
      ".agents/**",
      ".claude/skills/**",
      ".repos/**",
      "tools/oxlint/anti-slop/**",
    ],
    rules: {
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
      "effecttsgo/crypto-random-uuid-in-effect": "error",
      "effecttsgo/global-console-in-effect": "error",
      "effecttsgo/global-date-in-effect": "error",
      "effecttsgo/global-random": "error",
      "effecttsgo/global-random-in-effect": "error",
      "effecttsgo/global-timers-in-effect": "error",
      "effecttsgo/instance-of-schema": "error",
      "effecttsgo/missing-effect-service-dependency": "error",
      "effecttsgo/process-env-in-effect": "error",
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
      "import/no-unassigned-import": [
        "error",
        {
          allow: ["**/*.css"],
        },
      ],
      "regexp/no-super-linear-backtracking": "error",
      "regexp/no-dupe-disjunctions": "error",
      "regexp/no-unused-capturing-group": "error",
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
      "import/no-cycle": "error",
      "import/no-duplicates": "error",
      eqeqeq: [
        "error",
        "always",
        {
          null: "ignore",
        },
      ],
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
      "jsx-a11y/no-autofocus": [
        "error",
        {
          ignoreNonDOM: true,
        },
      ],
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
      "eslint/operator-assignment": "error",
      "eslint/prefer-exponentiation-operator": "error",
      "eslint/prefer-template": "error",
      "eslint/yoda": "error",
      "import/first": "error",
      "import/no-commonjs": "error",
      "import/no-mutable-exports": "error",
      "oxc/no-const-enum": "error",
      "promise/no-nesting": "error",
      "promise/param-names": "error",
      "react/jsx-boolean-value": "error",
      "react/jsx-curly-brace-presence": "error",
      "react/jsx-fragments": "error",
      "react/no-clone-element": "error",
      "react/no-danger": "error",
      "react/no-react-children": "error",
      "react/self-closing-comp": "error",
      "typescript/consistent-type-assertions": "error",
      "typescript/consistent-type-exports": "error",
      "typescript/no-inferrable-types": "error",
      "typescript/no-namespace": "error",
      "typescript/prefer-find": "error",
      "typescript/prefer-for-of": "error",
      "typescript/prefer-string-starts-ends-with": "error",
      "unicorn/error-message": "error",
      "unicorn/no-zero-fractions": "error",
      "unicorn/prefer-includes": "error",
      "unicorn/prefer-negative-index": "error",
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
      {
        name: "react-doctor",
        specifier: "oxlint-plugin-react-doctor",
      },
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
        /** Undoes the preset's overrides that turn these off for TypeScript, test and JavaScript files. */
        files: ["**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"],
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
        /** The React Doctor rules that cover what the rules above miss: effect cleanup, server rendering, fetch handling and TanStack. */
        files: ["src/**", "convex/**", "shared/**"],
        rules: {
          "react-doctor/effect-needs-cleanup": "error",
          "react-doctor/effect-listener-cleanup-mismatch": "error",
          "react-doctor/effect-listener-cleanup-reference-mismatch": "error",
          "react-doctor/effect-observer-needs-disconnect": "error",
          "react-doctor/effect-raf-loop-needs-cancel": "error",
          "react-doctor/effect-remove-listener-inline-handler": "error",
          "react-doctor/debounce-no-cleanup": "error",
          "react-doctor/no-async-effect-callback": "error",
          "react-doctor/no-effect-wrapper-discards-callback-cleanup-return": "error",
          "react-doctor/no-set-state-after-await-in-effect": "error",
          "react-doctor/no-stale-timer-ref": "error",
          "react-doctor/pointer-capture-needs-cancel-handler": "error",
          "react-doctor/no-create-object-url-in-render": "error",
          "react-doctor/no-create-object-url-without-revoke": "error",
          "react-doctor/no-hydration-branch-on-browser-global": "error",
          "react-doctor/no-locale-format-in-render": "error",
          "react-doctor/no-match-media-in-state-initializer": "error",
          "react-doctor/no-nondeterministic-id-value-in-render-body": "error",
          "react-doctor/no-unguarded-browser-global-at-module-scope": "error",
          "react-doctor/no-unguarded-browser-global-in-render-or-hook-init": "error",
          "react-doctor/rendering-hydration-mismatch-time": "error",
          "react-doctor/no-async-event-handler-without-reentry-guard": "error",
          "react-doctor/no-fetch-in-effect": "error",
          "react-doctor/no-fetch-response-used-without-status-check": "error",
          "react-doctor/no-loading-flag-reset-outside-finally": "error",
          "react-doctor/no-promise-then-side-effect-in-effect-without-catch": "error",
          "react-doctor/no-boolean-toggle-without-functional-update": "error",
          "react-doctor/no-side-effect-in-state-updater-function": "error",
          "react-doctor/async-parallel": "error",
          "react-doctor/server-sequential-independent-await": "error",
          "react-doctor/query-destructure-result": "error",
          "react-doctor/query-floating-mutate-async": "error",
          "react-doctor/query-mutation-missing-invalidation": "error",
          "react-doctor/query-no-mutation-in-effect-as-read": "error",
          "react-doctor/query-no-query-in-effect": "error",
          "react-doctor/query-no-usequery-for-mutation": "error",
          "react-doctor/query-no-void-query-fn": "error",
          "react-doctor/query-stable-query-client": "error",
          "react-doctor/tanstack-table-no-unstable-data-or-columns": "error",
          "react-doctor/tanstack-form-on-submit-requires-prevent-default": "error",
          "react-doctor/tanstack-start-get-mutation": "error",
          "react-doctor/tanstack-start-loader-parallel-fetch": "error",
          "react-doctor/tanstack-start-no-anchor-element": "error",
          "react-doctor/tanstack-start-no-dynamic-server-fn-import": "error",
          "react-doctor/tanstack-start-no-navigate-in-render": "error",
          "react-doctor/tanstack-start-no-secrets-in-loader": "error",
          "react-doctor/tanstack-start-redirect-in-try-catch": "error",
          "react-doctor/tanstack-start-server-fn-method-order": "error",
          "react-doctor/tanstack-start-server-fn-validate-input": "error",
          "react-doctor/no-permanent-will-change": "error",
          "react-doctor/no-transition-all": "error",
          "react-doctor/auth-token-in-web-storage": "error",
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
              pattern: String.raw`^(require|assertLocalDeployment|isLocalDeployment|getCurrent(User|Membership)|get\w*WithMembership)`,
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
                noRelativeImportInConvex,
                noDirectConvexTest,
                noUncheckedIdInConvex,
                noEffectRootImport,
              ],
            },
          ],
        },
      },
      {
        /** Tests build ids for fixtures with `asId`, and may import from the `effect` root because Convex doesn't deploy them. */
        files: [
          "convex/**/*.test.ts",
          "convex/**/*.test.tsx",
          "convex/**/*.testHelper.ts",
          "convex/test/**",
        ],
        rules: {
          "no-restricted-imports": [
            "error",
            { patterns: [noRelativeImportInConvex, noDirectConvexTest] },
          ],
        },
      },
      {
        /** Convex deploys any other TypeScript file here as a module and lists it in the generated `api`, whose types the fixtures use. */
        files: ["convex/test/**"],
        rules: {
          "vitest/consistent-test-filename": [
            "error",
            { allTestPattern: ".*", pattern: String.raw`\.(testHelper|test)\.tsx?$` },
          ],
        },
      },
      {
        /** Proxies Convex's `db`, query and index range builder to record what a mutation reads and writes, so it handles methods and values it cannot type. */
        files: ["convex/test/occ.testHelper.ts"],
        rules: {
          "anti-slop/no-runtime-typeof": "off",
          "anti-slop/no-unknown-parameters": "off",
          "quality/no-reflect-get": "off",
          "quality/no-reflect-apply": "off",
          "quality/no-unknown-returns": "off",
          "quality/no-object-parameters": "off",
          "typescript/no-unsafe-return": "off",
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
                "it.prop",
                "it.effect",
                "it.effect.prop",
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
        files: ["src/**/*.ts", "src/**/*.tsx"],
        rules: {
          "eslint/no-console": "error",
          "huia/effect-log-fields": "error",
          "huia/render-pure": "error",
          "huia/design-token-colors": "error",
          "react/only-export-components": ["error", { allowConstantExport: true }],
          "huia/text-and-row-primitives": "error",
          "react/forbid-elements": ["error", { forbid: rawControls }],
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
          "no-restricted-globals": ["error", { name: "Intl", message: formatThroughFormatModule }],
          "no-restricted-properties": [
            "error",
            ...["toLocaleString", "toLocaleDateString", "toLocaleTimeString"].map((property) => ({
              property,
              message: formatThroughFormatModule,
            })),
          ],
          "react/forbid-component-props": [
            "error",
            {
              forbid: [
                noAsChild,
                ...["href", "to"].map((propName) => ({
                  propName,
                  disallowedFor: ["Button"],
                  message:
                    "A link styled as a button is <Link className={cn(buttonVariants({}))}>, not <Button>.",
                })),
              ],
            },
          ],
          "react/forbid-dom-props": ["error", { forbid: [noAsChild] }],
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
                noRelativeImportInSrc,
              ],
            },
          ],
        },
      },
      {
        /** React errors in the browser go to the console. */
        files: ["src/lib/error-tracking.ts"],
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
          /** A route file holds createFileRoute and its config; its page body lives in src/features/<domain>/. */
          "eslint/max-lines": ["error", { max: 160 }],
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
        /** react-pdf instantiates a Page `layout` template afresh for each output page, so it keeps no state to lose. */
        files: ["src/features/door-list/pdf/door-list-document.tsx"],
        rules: {
          "react/no-unstable-nested-components": ["error", { propNamePattern: "layout" }],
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
          "jsx-a11y/no-noninteractive-element-interactions": "off",
          "huia/text-and-row-primitives": "off",
          "react/forbid-elements": "off",
          "huia/no-bespoke-styles": "off",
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
        files: [
          "src/features/mcp/mcp-test-helper.ts",
          "src/features/mcp/**/*.test.ts",
          "src/features/participants/participant-csv.property.test.ts",
          "src/features/participants/participant-form.property.test.ts",
        ],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [noRelativeImportInSrc, noDirectConvexTest],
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
                noEffectRootImport,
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
  server: {
    /** Vite's CORS middleware answers every `OPTIONS` request itself. With it off, Huia's routes answer in dev as they do on the deployed Worker. */
    cors: false,
    watch: { ignored: ["**/.repos/**"] },
  },
  build: { sourcemap: false },
  /** The PDF worker loads its renderer through `import()`, which the default format cannot split into files. */
  worker: { format: "es" },
  environments: uploadSourcemaps ? { client: { build: { sourcemap: "hidden" } } } : {},
  plugins: lazyPlugins(() => [
    tailwindcss(),
    tanstackStart(),
    viteReact({ refreshExclude: noFastRefresh }),
    ...sentryPlugins(),
  ]),
  test: {
    environment: "edge-runtime",
    env: {
      STRIPE_EMULATOR_STATE_FILE: path.join(tmpdir(), `huia-stripe-emulator-${process.pid}.json`),
    },
    exclude: [...configDefaults.exclude, ".agents/skills/**", ".claude/skills/**", ".repos/**"],
    /** Reuses each worker across test files instead of starting one per file, which roughly triples the speed of a full run. A test file must therefore leave no state behind: restore its spies, end its timers, and keep module-level state per test. The setup file undoes env and global stubs and reloads modules before each file. */
    isolate: false,
    setupFiles: ["convex/test/testFileSetup.testHelper.ts"],
    testTimeout: HANG_TIMEOUT_MS,
    hookTimeout: HANG_TIMEOUT_MS,
    sequence: { shuffle: true },
    retry: 0,
    maxWorkers: testMaxWorkers(process.env),
    reporters: [...configDefaults.reporters, shuffleSeedReporter()],
  },
});

export default config;
