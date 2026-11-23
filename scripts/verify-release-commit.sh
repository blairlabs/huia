#!/usr/bin/env bash
set -euo pipefail

sha="${1:?usage: verify-release-commit.sh <sha> [default-branch]}"
default_branch="${2:-main}"
repository="${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}"

if ! git merge-base --is-ancestor "$sha" "origin/$default_branch"; then
  echo "::error::Commit $sha is not an ancestor of origin/$default_branch; refusing to publish a release from it."
  exit 1
fi

passed="$(gh api \
  "repos/$repository/actions/workflows/ci.yml/runs?head_sha=$sha&event=push&branch=$default_branch&status=success&per_page=1" \
  --jq '.total_count')"

if ! [ "$passed" -ge 1 ] 2>/dev/null; then
  echo "::error::CI has not succeeded for $sha on $default_branch; refusing to publish a release from it."
  exit 1
fi

echo "Commit $sha is on $default_branch and CI succeeded."
