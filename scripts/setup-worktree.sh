#!/usr/bin/env bash
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

if ! command -v pnpm >/dev/null 2>&1; then
  echo "setup-worktree: pnpm not found. Install pnpm, then run 'pnpm install'." >&2
  exit 1
fi

pnpm install --frozen-lockfile

if ! pnpm db:seed; then
  echo "setup-worktree: warning: could not seed the local database." >&2
  echo "setup-worktree: run 'pnpm db:seed' when ready; the app still starts without it." >&2
fi
