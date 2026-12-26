#!/usr/bin/env bash
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

# A linked worktree shares the main checkout's .repos rather than writing its own
# 300 MB copy: a sparse checkout leaves /.repos/ out and a symlink points at the
# main checkout's. sparse.expectFilesOutsideOfPatterns stops git reading the files
# behind the symlink as this worktree's, and .gitignore ignores the symlink.
share_reference_repos() {
  if [ "$(git rev-parse --path-format=absolute --git-dir)" = "$(git rev-parse --path-format=absolute --git-common-dir)" ] ||
    [ -L .repos ] || [ "$(git config --get core.sparseCheckout || true)" = "true" ]; then
    return 0
  fi

  # The main worktree, or the worktree on main when the repository is bare.
  local main_checkout
  main_checkout="$(git worktree list --porcelain | awk '
    /^worktree / { path = substr($0, 10); if (first == "") first = path }
    /^bare$/ && path == first { first = "-" }
    /^branch refs\/heads\/main$/ { on_main = path }
    END { print (first != "-" ? first : on_main) }')"

  if [ -z "$main_checkout" ] || [ "$main_checkout" = "$(git rev-parse --show-toplevel)" ] ||
    [ ! -d "$main_checkout/.repos" ] || [ -L "$main_checkout/.repos" ]; then
    echo "setup-worktree: the main checkout has no .repos to share; keeping this worktree's copy." >&2
    return 0
  fi

  git sparse-checkout set --no-cone '/*' '!/.repos/' || return 1
  git config --worktree sparse.expectFilesOutsideOfPatterns true || return 1
  ln -s "$main_checkout/.repos" .repos || return 1
  echo "setup-worktree: .repos links to the main checkout's copy; before 'pnpm sync:repos' here, run 'rm .repos && git sparse-checkout disable'."
}

if ! share_reference_repos; then
  echo "setup-worktree: could not link .repos to the main checkout's copy; restoring this worktree's own." >&2
  rm -f .repos 2>/dev/null || true
  git sparse-checkout disable
fi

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

pnpm db:seed
