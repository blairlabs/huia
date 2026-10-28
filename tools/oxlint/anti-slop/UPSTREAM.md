# anti-slop provenance

Vendored copy of [dmmulroy/anti-slop](https://github.com/dmmulroy/anti-slop).

- Source revision: `13909c9e07590f5a85d93c62712259fe14a883f7` (main, 2026-10-14).
- Copied from `skills/install-anti-slop/assets/anti-slop/` in that revision, which is
  the skill's bundled snapshot of `src/` with rule tests omitted.
- Installed plugin: `tools/oxlint/anti-slop/index.ts` (`anti-slop`). The opt-in
  `effect/` plugin is vendored but not registered because this project does not
  depend on Effect directly.
- Compatible `@oxlint/plugins` is pinned to the project's `oxlint` version (1.89.0).
- Local deviations: none. The plugin is ignored by oxlint, oxfmt and fallow so it is
  maintained as vendored third-party code rather than project source.
