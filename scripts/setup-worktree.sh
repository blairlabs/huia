#!/usr/bin/env bash
# Prepare a fresh git worktree (run by T3 Code via t3.json on worktree creation).
# Idempotent: safe to re-run. Needs no env files: `pnpm dev` and `pnpm db:seed`
# run against a local Convex backend stored in this worktree's .convex/.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

# 1. Trust the checked-in .envrc (`use flake`) for this worktree path.
if command -v direnv >/dev/null 2>&1 && [[ -f .envrc ]]; then
  direnv allow .
fi

# 2. Run pnpm directly, or via the Nix dev shell if pnpm is not on PATH.
run_pnpm() {
  if command -v pnpm >/dev/null 2>&1; then
    pnpm "$@"
  elif command -v nix >/dev/null 2>&1; then
    nix develop --command pnpm "$@"
  else
    echo "setup-worktree: pnpm not found. Install pnpm or Nix, then run 'pnpm install'." >&2
    exit 1
  fi
}

run_pnpm install --frozen-lockfile

# 3. Create the local Convex backend and seed it (a no-op once seeded).
# Seeding downloads the Convex backend, so it can fail without a network or
# with a CLI problem. Installation succeeded, so keep the worktree usable and
# tell the user how to finish rather than failing setup.
if ! run_pnpm db:seed; then
  echo "setup-worktree: warning: could not seed the local database." >&2
  echo "setup-worktree: run 'pnpm db:seed' when ready; the app still starts without it." >&2
fi
