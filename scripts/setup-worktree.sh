#!/usr/bin/env bash
# Prepare a fresh git worktree (run by T3 Code via t3.json on worktree creation).
# Idempotent: safe to re-run. Never overwrites existing files or prints secrets.
# Needs no env files: `pnpm dev` and `pnpm db:seed` run against a local Convex
# backend stored in this worktree's .convex/.
set -euo pipefail

worktree_root="$(git rev-parse --show-toplevel)"
main_root="$(cd "$(git rev-parse --path-format=absolute --git-common-dir)/.." && pwd)"
cd "$worktree_root"

# 1. Copy gitignored env files (.env, .env.local, ...) from the main checkout.
if [[ "$main_root" != "$worktree_root" ]]; then
  shopt -s nullglob
  for source_file in "$main_root"/.env*; do
    name="$(basename "$source_file")"
    [[ -f "$source_file" ]] || continue
    if [[ -e "$name" ]]; then
      echo "setup-worktree: $name already exists, leaving it untouched"
    else
      cp -p "$source_file" "$name"
      echo "setup-worktree: copied $name from main checkout"
    fi
  done
  shopt -u nullglob
fi

# 2. Install dependencies. pnpm switches itself to the "packageManager" version.
if ! command -v pnpm >/dev/null 2>&1; then
  echo "setup-worktree: pnpm not found. Install pnpm, then run 'pnpm install'." >&2
  exit 1
fi

pnpm install --frozen-lockfile

# 3. Create the local Convex backend and seed it (a no-op once seeded).
# Seeding downloads the Convex backend, so it can fail without a network or
# with a CLI problem. Installation succeeded, so keep the worktree usable and
# tell the user how to finish rather than failing setup.
if ! pnpm db:seed; then
  echo "setup-worktree: warning: could not seed the local database." >&2
  echo "setup-worktree: run 'pnpm db:seed' when ready; the app still starts without it." >&2
fi
