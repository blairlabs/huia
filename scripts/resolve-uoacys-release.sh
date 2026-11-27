#!/usr/bin/env bash
set -euo pipefail

die() { printf '::error::%s\n' "$*" >&2; exit 1; }

repo=blairlabs/huia
version='v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)'
[[ "${GITHUB_REPOSITORY:-}" == "$repo" && "${GITHUB_REF:-}" == refs/heads/main &&
   "${GITHUB_EVENT_NAME:-}" == workflow_run ]] || die "Not a UOACYS release event."

run="$(jq -ce --arg repo "$repo" --arg version "^$version$" '
  select(.action == "completed" and .repository.full_name == $repo)
  | .workflow_run
  | select(.event == "push" and .status == "completed" and .conclusion == "success"
      and .path == ".github/workflows/publish-image.yml"
      and .head_repository.full_name == $repo and .repository.full_name == $repo
      and (.head_branch | type == "string" and test($version))
      and (.head_sha | type == "string" and test("^[0-9a-f]{40}$"))
      and (.id | type == "number" and . > 0)
      and (.run_attempt | type == "number" and . > 0))
' "$GITHUB_EVENT_PATH")" || die "Not a successful stable-tag Publish image push."

tag="$(jq -r '.head_branch' <<< "$run")"
sha="$(jq -r '.head_sha' <<< "$run")"
id="$(jq -r '.id' <<< "$run")"
attempt="$(jq -r '.run_attempt' <<< "$run")"
[[ "$id" =~ ^[1-9][0-9]*$ && "$attempt" =~ ^[1-9][0-9]*$ ]] || die "Invalid publish run identity."

jobs="$(gh api "repos/$repo/actions/runs/$id/attempts/$attempt/jobs?per_page=100")"
jq -e '
  [.jobs[] | select(.name == "verify-release" and .conclusion == "success")
    | .steps[] | select(.name == "Require a tagged commit on main with passing CI" and .conclusion == "success")]
    | length == 1
' <<< "$jobs" > /dev/null || die "Publish attempt did not verify a tagged commit."
jq -e '
  [.jobs[] | select(.name == "publish" and .conclusion == "success")
    | .steps[] | select(.name == "Build and push" and .conclusion == "success")]
    | length == 1
' <<< "$jobs" > /dev/null || die "Publish attempt did not push the release image."

[[ "$(git rev-parse --verify "refs/tags/$tag^{commit}")" == "$sha" ]] ||
  die "Release tag does not point to the published commit."
git merge-base --is-ancestor "$sha" refs/remotes/origin/main ||
  die "Published commit is not on main."

latest="$(git tag --list --sort=-version:refname | grep -m 1 -E "^$version$")"
if [[ "$tag" != "$latest" ]]; then
  echo "Skipping $tag: $latest is the newest stable tag."
  exit 0
fi

git worktree add --detach "$GITHUB_WORKSPACE/.uoacys-release" "$sha"
printf 'tag=%s\nsha=%s\n' "$tag" "$sha" >> "$GITHUB_OUTPUT"
