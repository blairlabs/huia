#!/usr/bin/env bash
# Prepare a fresh git worktree (run by T3 Code via t3.json on worktree creation).
# Idempotent: safe to re-run. Never overwrites existing files or prints secrets.
set -euo pipefail

worktree_root="$(git rev-parse --show-toplevel)"
main_root="$(cd "$(git rev-parse --path-format=absolute --git-common-dir)/.." && pwd)"
cd "$worktree_root"

# 1. Copy gitignored env files (.env, .env.local, ...) from the main checkout.
if [[ "$main_root" != "$worktree_root" ]]; then
  shopt -s nullglob
  for source_file in "$main_root"/.env*; do
    name="$(basename "$source_file")"
    [[ -f "$source_file" && "$name" != ".envrc" ]] || continue
    if [[ -e "$name" ]]; then
      echo "setup-worktree: $name already exists, leaving it untouched"
    else
      cp -p "$source_file" "$name"
      echo "setup-worktree: copied $name from main checkout"
    fi
  done
  shopt -u nullglob
fi

# 2. Trust the checked-in .envrc (`use flake`) for this worktree path.
if command -v direnv >/dev/null 2>&1 && [[ -f .envrc ]]; then
  direnv allow .
fi

# 3. Install dependencies, via the Nix dev shell if pnpm is not on PATH.
if command -v pnpm >/dev/null 2>&1; then
  pnpm install --frozen-lockfile
elif command -v nix >/dev/null 2>&1; then
  nix develop --command pnpm install --frozen-lockfile
else
  echo "setup-worktree: pnpm not found. Install pnpm or Nix, then run 'pnpm install'." >&2
  exit 1
fi
