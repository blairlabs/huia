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
