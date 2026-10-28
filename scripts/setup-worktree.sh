#!/usr/bin/env bash
# Prepare a fresh git worktree (run by T3 Code via t3.json on worktree creation).
# Idempotent: safe to re-run. Needs no env files: `pnpm dev` and `pnpm db:seed`
# run against a local Convex backend stored in this worktree's .convex/.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

# 1. Install dependencies. pnpm switches itself to the "packageManager" version.
if ! command -v pnpm >/dev/null 2>&1; then
  echo "setup-worktree: pnpm not found. Install pnpm, then run 'pnpm install'." >&2
  exit 1
fi

pnpm install --frozen-lockfile

# 2. Create the local Convex backend and seed it (a no-op once seeded).
# Seeding downloads the Convex backend, so it can fail without a network or
# with a CLI problem. Installation succeeded, so keep the worktree usable and
# tell the user how to finish rather than failing setup.
if ! pnpm db:seed; then
  echo "setup-worktree: warning: could not seed the local database." >&2
  echo "setup-worktree: run 'pnpm db:seed' when ready; the app still starts without it." >&2
fi
