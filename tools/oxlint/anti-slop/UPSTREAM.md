# anti-slop provenance

Vendored copy of [dmmulroy/anti-slop](https://github.com/dmmulroy/anti-slop).

- Source revision: `13909c9e07590f5a85d93c62712259fe14a883f7` (main, 2026-10-14).
- Copied from `skills/install-anti-slop/assets/anti-slop/` in that revision, which is
  the skill's bundled snapshot of `src/` with rule tests omitted.
- Installed plugin: `tools/oxlint/anti-slop/index.ts` (`anti-slop`). The vendored
  `effect/` plugin is registered as `anti-slop-effect`.
- Plugin authoring imports use the API bundled at `vite-plus/lint/plugins`.
- Removed rules: `no-array-filter-map`, `no-chained-type-assertions`,
  `no-conditional-empty-object-spread`, `no-known-value-widening`,
  `no-object-parameters`, `no-reduce-accumulator-copy`, `no-reflect-apply`,
  `no-reflect-get`, `no-unknown-returns`, `no-unknown-type-aliases`,
  `no-unsafe-dictionary-type` and `no-widen-then-assert`, with the shared
  helpers only they used. `@cloudflare/oxlint-config` runs the same rules as
  `quality/*`, ported from this revision by `@nkzw/oxlint-config`. The
  remaining rules are the ones that preset does not cover.
- Local deviations: the test-framework import matcher also recognizes
  `vite-plus/test` and `@effect/vitest`; the `effect/` plugin's
  `no-service-constructor-imports` also treats `@/` aliases as project-local because Huia imports through path aliases
  rather than relative paths. The plugin is ignored by Vite+ lint, format and
  fallow so it is maintained as vendored third-party code rather than project
  source.
- Local deviations in the `effect/` plugin, tested in `tools/oxlint/huia.test.ts`
  (`anti-slop-effect oxlint rules`):
  - `no-manual-tagged-construction` also exempts `_tag` objects in
    `Match.whenOr` and `Match.whenAnd` patterns and in nested object or array
    sub-patterns of any `Match` pattern argument (`shared/tagged-values.ts`
    `isMatchPatternObject`).
  - `no-manual-tag-comparison` and `no-manual-effect-error-tag` also see `_tag`
    reads through an optional chain (`value?._tag`), in comparisons and `switch`
    discriminants (`shared/tagged-values.ts` `tagMember`), and still pick the
    `reason` message for a grouped receiver (`(error?.reason)?._tag`).
  - `no-service-constructor-imports` skips type-only imports
    (`import type { makeX }` and `import { type makeX }`).
- Added rule, not from anti-slop: `effect/rules/no-manual-effect-runtime-in-tests.ts`
  is adapted from [T3 Code](https://github.com/pingdotgg/t3code) at
  `86534db4d3525a070589a234d660a3e0373a42ea`, the last revision with the
  `maxOccurrences` option (MIT, notice kept in the file). It also reports a runner
  passed as a value (`pipe(program, Effect.runPromise)`), not only a direct call.
- Added rule, not from anti-slop: `effect/rules/prefer-effect-fn.ts` is copied from
  [T3 Code](https://github.com/pingdotgg/t3code) at
  `cfb602acaa2a413b151213a8ac63cd8d940965ba` (MIT, notice kept in the file). It has a
  different plugin import, a named export, and a message that allows
  `Effect.fnUntraced` freely.
