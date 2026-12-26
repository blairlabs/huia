#!/usr/bin/env bash
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

if ! command -v pnpm >/dev/null 2>&1 && [ -n "${SHELL:-}" ]; then
  PATH="$("$SHELL" -lc 'printenv PATH' </dev/null 2>/dev/null || true):$PATH"
  export PATH
fi

if ! command -v pnpm >/dev/null 2>&1; then
  echo "setup-worktree: pnpm not found on PATH or in your login shell ($PATH)." >&2
  echo "setup-worktree: install pnpm, then run 'pnpm install && pnpm -C site install --frozen-lockfile && pnpm db:seed'." >&2
  exit 1
fi

# Trait definitions and `.env` stay out of Git, so a new worktree starts with none.
# Copy them from the main checkout, keeping any the worktree already has.
# `.env.local` is not copied: it points at the worktree's own Convex backend.
main_checkout="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
shopt -s nullglob
main_traits=("$main_checkout"/.agents/traits/*.md)
shopt -u nullglob
if [ "$main_checkout" != "$PWD" ] && [ "${#main_traits[@]}" -gt 0 ]; then
  mkdir -p .agents/traits
  for trait in "${main_traits[@]}"; do
    [ -e ".agents/traits/${trait##*/}" ] || cp "$trait" .agents/traits/
  done
fi
if [ -f "$main_checkout/.env" ] && [ ! -e .env ]; then
  cp -p "$main_checkout/.env" .env
fi

pnpm install --frozen-lockfile
pnpm -C site install --frozen-lockfile

pnpm db:seed
