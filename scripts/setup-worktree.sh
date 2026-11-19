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

pnpm install --frozen-lockfile
pnpm -C site install --frozen-lockfile

if ! pnpm db:seed; then
  echo "setup-worktree: warning: could not seed the local database." >&2
  echo "setup-worktree: run 'pnpm db:seed' when ready; the app still starts without it." >&2
fi
