# anti-slop provenance

Vendored copy of [dmmulroy/anti-slop](https://github.com/dmmulroy/anti-slop).

- Source revision: `13909c9e07590f5a85d93c62712259fe14a883f7` (main, 2026-10-14).
- Copied from `skills/install-anti-slop/assets/anti-slop/` in that revision, which is
  the skill's bundled snapshot of `src/` with rule tests omitted.
- Installed plugin: `tools/oxlint/anti-slop/index.ts` (`anti-slop`). The vendored
  `effect/` plugin is registered as `anti-slop-effect`.
- Plugin authoring imports use the API bundled at `vite-plus/lint/plugins`.
- Local deviations: the test-framework import matcher also recognizes
  `vite-plus/test`; the `effect/` plugin's `no-service-constructor-imports` also
  treats `@/` aliases as project-local because Huia imports through path aliases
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
    discriminants (`shared/tagged-values.ts` `tagMember`).
  - `no-service-constructor-imports` skips type-only imports
    (`import type { makeX }` and `import { type makeX }`).
  - `prefer-effect-match` takes an `ignoredProperties` option. A chained
    ternary comparing a member with one of those property names is not
    reported. Huia sets `["kind"]` because Convex `kind` unions branch with
    `switch` and `casesHandled`.
