#!/usr/bin/env bash
set -euo pipefail

scripts="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
workflow="$scripts/../.github/workflows/deploy-uoacys.yml"
for line in '  workflow_run:' '    workflows: [Publish image]' '    types: [completed]' 'permissions: {}' \
  "      vars.UOACYS_AUTO_DEPLOY == 'true' &&" "      github.event.workflow_run.event == 'push' &&" \
  "      github.event.workflow_run.conclusion == 'success' &&" '      group: uoacys-production' \
  '      cancel-in-progress: false' '    environment: uoacys-production'; do
  grep -Fxq -- "$line" "$workflow" || { echo "Workflow is missing: $line" >&2; exit 1; }
done
if grep -Eq '^  (push|pull_request|pull_request_target|workflow_dispatch|schedule):' "$workflow" ||
  [[ "$(grep -c 'secrets.UOACYS_CONVEX_DEPLOY_KEY' "$workflow")" != 1 ]]; then
  echo "Workflow must only follow Publish image and expose the Convex key to one step." >&2
  exit 1
fi

scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
export GITHUB_WORKSPACE="$scratch/repo" GITHUB_OUTPUT="$scratch/output" GITHUB_STEP_SUMMARY="$scratch/summary"
export GITHUB_REPOSITORY=blairlabs/huia GITHUB_EVENT_NAME=workflow_run GITHUB_REF=refs/heads/main
export GITHUB_RUN_ID=123 GITHUB_RUN_ATTEMPT=1 GITHUB_EVENT_PATH="$scratch/event"
export FIXTURE="$scratch"
export IMAGE=australia-southeast1-docker.pkg.dev/huia-releases/huia/huia
MANIFEST="sha256:$(printf '%064d' 1)"
PLATFORM="sha256:$(printf '%064d' 2)"
CURRENT="sha256:$(printf '%064d' 3)"
export MANIFEST PLATFORM CURRENT
export PATH="$scratch/bin:$PATH"
mkdir "$scratch/bin"

cat > "$scratch/bin/fake" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
case "${0##*/}:$*" in
  gh:api*) [[ "$2" == 'repos/blairlabs/huia/actions/runs/42/attempts/1/jobs?per_page=100' ]]; cat "$FIXTURE/jobs" ;;
  gcloud:auth*) [[ "$*" == 'auth configure-docker australia-southeast1-docker.pkg.dev --quiet' ]] ;;
  gcloud:run*)
    [[ "$*" == *'--project=huia-uoacys --region=australia-southeast1 --platform=managed --quiet'* ]]
    case "$2:$3:$4" in
      services:describe:huia)
        if [[ -e "$FIXTURE/updated" ]]; then
          jq '.metadata.generation = 2 | .status.observedGeneration = 2
            | .status.latestReadyRevisionName = "huia-rel-123-1"
            | .status.latestCreatedRevisionName = "huia-rel-123-1"
            | .status.traffic[0].revisionName = "huia-rel-123-1"' "$FIXTURE/service"
        else
          cat "$FIXTURE/service"
        fi ;;
      revisions:describe:huia-*)
        digest="$CURRENT"
        configured="$IMAGE@sha256:${CURRENT#sha256:}"
        if [[ "$4" == huia-rel-123-1 ]]; then
          digest="${RESOLVED_DIGEST:-$PLATFORM}"
          configured="$IMAGE@$MANIFEST"
        fi
        jq -n --arg name "$4" --arg resolved "$IMAGE@$digest" --arg configured "$configured" '
          {metadata:{namespace:"613597211222",name:$name,labels:{"serving.knative.dev/service":"huia"}},
          spec:{containers:[{image:$configured}]}, status:{imageDigest:$resolved}}' ;;
      services:update:huia)
        [[ "$*" == *"--image=$IMAGE@$MANIFEST --revision-suffix=rel-123-1" ]]
        [[ ! -v CONVEX_DEPLOY_KEY ]]
        echo cloud-run >> "$FIXTURE/calls"
        [[ "${UPDATE_FAIL:-0}" == 0 ]]
        touch "$FIXTURE/updated" ;;
      *) exit 99 ;;
    esac ;;
  docker:buildx*)
    case "$*" in
      *--raw) jq -n --arg digest "$PLATFORM" '{schemaVersion:2,manifests:[{platform:{os:"linux",architecture:"amd64"},digest:$digest}]}' ;;
      *ghcr.io*) echo "${MIRROR_DIGEST:-$MANIFEST}" ;;
      *) echo "$MANIFEST" ;;
    esac ;;
  docker:pull*) [[ "$*" == "pull --platform=linux/amd64 $IMAGE@"* ]] ;;
  docker:image*)
    sha="${LABEL_SHA:-$RELEASE_SHA}"
    if [[ "$*" == *"@$CURRENT" ]]; then sha="${CURRENT_SHA:-$BASE_SHA}"; fi
    jq -n --arg sha "$sha" --arg tag "$RELEASE_TAG" '{
      "org.opencontainers.image.source":"https://github.com/blairlabs/huia",
      "org.opencontainers.image.revision":$sha, "org.opencontainers.image.version":$tag}' ;;
  curl:*)
    [[ "${*: -1}" == "https://huia-613597211222.australia-southeast1.run.app/healthz" ]]
    if [[ -e "$FIXTURE/updated" ]]; then
      echo smoke >> "$FIXTURE/calls"
      [[ "${SMOKE_FAIL:-0}" == 0 ]]
    fi
    printf 'ok\n200' ;;
  pnpm:*)
    [[ "$PWD" == "$GITHUB_WORKSPACE/.uoacys-release" && "${CONVEX_DEPLOY_KEY:-}" == 'prod:fiery-goose-703|fixture' ]]
    [[ "$*" == "exec convex deploy "* ]]
    echo convex >> "$FIXTURE/calls"
    [[ "${BACKEND_FAIL:-0}" == 0 ]] ;;
  *) exit 99 ;;
esac
MOCK
chmod +x "$scratch/bin/fake"
for cli in gh gcloud docker curl pnpm; do ln -s fake "$scratch/bin/$cli"; done

git init -q -b main "$GITHUB_WORKSPACE"
cd "$GITHUB_WORKSPACE"
git config user.name Fixture
git config user.email fixture@example.invalid
git config tag.gpgSign false
git config commit.gpgSign false
git commit -qm baseline --allow-empty
BASE_SHA="$(git rev-parse HEAD)"
export BASE_SHA
git tag v1.9.0
git commit -qm release --allow-empty
RELEASE_SHA="$(git rev-parse HEAD)"
export RELEASE_SHA RELEASE_TAG=v1.10.0
git tag -a "$RELEASE_TAG" -m release
git update-ref refs/remotes/origin/main HEAD

jq -n --arg sha "$RELEASE_SHA" --arg repo "$GITHUB_REPOSITORY" --arg tag "$RELEASE_TAG" '
  {action:"completed",repository:{full_name:$repo},workflow_run:{id:42,run_attempt:1,
  event:"push",status:"completed",conclusion:"success",path:".github/workflows/publish-image.yml",
  head_branch:$tag,head_sha:$sha,head_repository:{full_name:$repo},repository:{full_name:$repo}}}
' > "$scratch/event.good"
printf '%s\n' '{"jobs":[{"name":"verify-release","conclusion":"success","steps":[{"name":"Require a tagged commit on main with passing CI","conclusion":"success"}]},{"name":"publish","conclusion":"success","steps":[{"name":"Build and push","conclusion":"success"}]}]}' > "$scratch/jobs"

reject() {
  local expected="$1"
  shift
  if "$@" > "$scratch/result" 2>&1 || ! grep -Fq "$expected" "$scratch/result"; then
    cat "$scratch/result"
    echo "Expected refusal: $expected" >&2
    exit 1
  fi
}

for change in '.workflow_run.head_branch = "main"' '.workflow_run.head_branch = "v1.10.0-rc.1"' \
  '.workflow_run.head_branch = null' '.workflow_run.event = "pull_request"' '.workflow_run.event = "workflow_dispatch"' \
  '.workflow_run.conclusion = "failure"' '.workflow_run.head_repository.full_name = "fork/huia"' \
  '.workflow_run.path = ".github/workflows/other.yml"'; do
  jq "$change" "$scratch/event.good" > "$GITHUB_EVENT_PATH"
  reject "Not a successful stable-tag" bash "$scripts/resolve-uoacys-release.sh"
done
cp "$scratch/event.good" "$GITHUB_EVENT_PATH"
cp "$scratch/jobs" "$scratch/jobs.good"
jq '.jobs[1].conclusion = "skipped"' "$scratch/jobs.good" > "$scratch/jobs"
reject "did not push the release image" bash "$scripts/resolve-uoacys-release.sh"
mv "$scratch/jobs.good" "$scratch/jobs"
git tag -f "$RELEASE_TAG" "$BASE_SHA" > /dev/null
reject "does not point to the published commit" bash "$scripts/resolve-uoacys-release.sh"
git tag -fa "$RELEASE_TAG" -m release "$RELEASE_SHA" > /dev/null
git tag v1.11.0 "$BASE_SHA"
bash "$scripts/resolve-uoacys-release.sh" | grep -F 'Skipping v1.10.0'
[[ ! -e "$GITHUB_OUTPUT" ]]
git tag -d v1.11.0 > /dev/null
cp "$scratch/event.good" "$GITHUB_EVENT_PATH"
bash "$scripts/resolve-uoacys-release.sh"
grep -Fx "sha=$RELEASE_SHA" "$GITHUB_OUTPUT"

cat > "$scratch/service.good" <<'JSON'
{
  "metadata": {"name":"huia","namespace":"613597211222","generation":1,"labels":{"cloud.googleapis.com/location":"australia-southeast1"}},
  "spec": {"traffic":[{"latestRevision":true,"percent":100}],"template":{"spec":{"containers":[{"env":[
    {"name":"VITE_CONVEX_URL","value":"https://fiery-goose-703.convex.cloud"},
    {"name":"VITE_CONVEX_SITE_URL","value":"https://fiery-goose-703.convex.site"}
  ]}]}}},
  "status": {"observedGeneration":1,"conditions":[{"type":"Ready","status":"True"}],
    "latestCreatedRevisionName":"huia-old","latestReadyRevisionName":"huia-old",
    "traffic":[{"revisionName":"huia-old","percent":100}],
    "url":"https://huia-613597211222.australia-southeast1.run.app"}
}
JSON
for change in '.metadata.namespace = "123"' '.metadata.name = "wrong"' '.metadata.labels["cloud.googleapis.com/location"] = "wrong"' \
  '.spec.traffic[0].latestRevision = false' '.spec.template.spec.containers[0].env[0].value = "https://wrong.convex.cloud"'; do
  jq "$change" "$scratch/service.good" > "$scratch/service"
  reject "Expected the ready UOACYS service" bash "$scripts/deploy-uoacys.sh" prepare
done
cp "$scratch/service.good" "$scratch/service"
MIRROR_DIGEST="$CURRENT" reject "same immutable digest" bash "$scripts/deploy-uoacys.sh" prepare
LABEL_SHA="$BASE_SHA" reject "labels do not match" bash "$scripts/deploy-uoacys.sh" prepare
git commit -qm unreleased --allow-empty
CURRENT_SHA="$(git rev-parse HEAD)" reject "currently serving source" bash "$scripts/deploy-uoacys.sh" prepare
bash "$scripts/deploy-uoacys.sh" prepare
grep -Fx "digest=$MANIFEST" "$GITHUB_OUTPUT"
grep -Fx "platform_digest=$PLATFORM" "$GITHUB_OUTPUT"

export RELEASE_DIGEST="$MANIFEST" PLATFORM_DIGEST="$PLATFORM" SERVICE_GENERATION=1
export SERVICE_URL="https://huia-613597211222.australia-southeast1.run.app"
CONVEX_DEPLOY_KEY='prod:wrong|fixture' reject "deployment-scoped production key" bash "$scripts/deploy-uoacys.sh" deploy
export CONVEX_DEPLOY_KEY='prod:fiery-goose-703|fixture'
SERVICE_GENERATION=2 reject "changed since preflight" bash "$scripts/deploy-uoacys.sh" deploy
[[ ! -e "$scratch/calls" ]]
BACKEND_FAIL=1 reject "Cloud Run was not changed" bash "$scripts/deploy-uoacys.sh" deploy
[[ "$(cat "$scratch/calls")" == convex ]]

for failure in UPDATE_FAIL=1 RESOLVED_DIGEST="$CURRENT" SMOKE_FAIL=1; do
  rm -f "$scratch/updated"
  : > "$scratch/calls"
  reject "Cloud Run rollout or smoke check did not finish" env "$failure" bash "$scripts/deploy-uoacys.sh" deploy
  [[ "$(head -n 2 "$scratch/calls")" == $'convex\ncloud-run' ]]
done
rm "$scratch/updated"
: > "$scratch/calls"
bash "$scripts/deploy-uoacys.sh" deploy
[[ "$(cat "$scratch/calls")" == $'convex\ncloud-run\nsmoke' ]]
echo 'UOACYS offline rollout checks passed.'
