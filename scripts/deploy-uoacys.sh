#!/usr/bin/env bash
set -euo pipefail

die() { printf '::error::%s\n' "$*" >&2; exit 1; }

project=huia-uoacys
project_number=613597211222
region=australia-southeast1
service=huia
convex=fiery-goose-703
registry=australia-southeast1-docker.pkg.dev
image="$registry/huia-releases/huia/huia"
mirror=ghcr.io/blairlabs/huia
sha_pattern='^[0-9a-f]{40}$'
digest_pattern='^sha256:[0-9a-f]{64}$'
url_pattern='^https://huia-[a-z0-9-]+\.(a|australia-southeast1)\.run\.app$'
run_flags=(--project="$project" --region="$region" --platform=managed --quiet)
release_dir="${GITHUB_WORKSPACE:?}/.uoacys-release"

[[ "${RELEASE_SHA:-}" =~ $sha_pattern && "${RELEASE_TAG:-}" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ &&
   "$(git -C "$release_dir" rev-parse HEAD)" == "$RELEASE_SHA" ]] ||
  die "Checked-out source does not match the release."

service_state() {
  local state
  state="$(gcloud run services describe "$service" "${run_flags[@]}" --format=json)" || return
  jq -ce --arg project "$project_number" --arg region "$region" --arg service "$service" \
    --arg convex "$convex" --arg url "$url_pattern" '
    select(.metadata.namespace == $project and .metadata.name == $service
      and .metadata.labels["cloud.googleapis.com/location"] == $region
      and (.metadata.generation | type == "number" and . > 0)
      and .status.observedGeneration == .metadata.generation
      and ([.status.conditions[] | select(.type == "Ready" and .status == "True")] | length == 1)
      and .status.latestCreatedRevisionName == .status.latestReadyRevisionName
      and (.status.latestReadyRevisionName | type == "string" and test("^huia-[a-z0-9-]+$"))
      and .spec.traffic == [{latestRevision: true, percent: 100}]
      and (.status.traffic | length == 1 and .[0].percent == 100)
      and .status.traffic[0].revisionName == .status.latestReadyRevisionName
      and (.status.url | type == "string" and test($url))
      and (.spec.template.spec.containers | length == 1)
      and ([.spec.template.spec.containers[0].env[]? | select(.name == "VITE_CONVEX_URL") | .value]
        == ["https://" + $convex + ".convex.cloud"])
      and ([.spec.template.spec.containers[0].env[]? | select(.name == "VITE_CONVEX_SITE_URL") | .value]
        == ["https://" + $convex + ".convex.site"]))
    | {generation: .metadata.generation, revision: .status.latestReadyRevisionName, url: .status.url}
  ' <<< "$state"
}

revision_image() {
  gcloud run revisions describe "$1" "${run_flags[@]}" --format=json |
    jq -ce --arg project "$project_number" --arg service "$service" --arg revision "$1" '
      select(.metadata.namespace == $project and .metadata.name == $revision
        and .metadata.labels["serving.knative.dev/service"] == $service)
      | {configured: .spec.containers[0].image, resolved: .status.imageDigest}
      | select((.configured | type == "string") and (.resolved | type == "string"))
    '
}

image_labels() {
  docker pull --platform=linux/amd64 "$1" >&2 &&
    docker image inspect --format '{{json .Config.Labels}}' "$1"
}

smoke() {
  local health
  health="$(curl --silent --show-error --fail --proto '=https' --max-time 20 \
    --retry 3 --retry-max-time 90 --write-out '\n%{http_code}' "$1/healthz")" &&
    [[ "$health" == $'ok\n200' ]]
}

case "${1:-}" in
  prepare)
    state="$(service_state)" ||
      die "Expected the ready UOACYS service with one container, latest-only traffic, and the pinned Convex URLs."
    generation="$(jq -r '.generation' <<< "$state")"
    current_revision="$(jq -r '.revision' <<< "$state")"
    url="$(jq -r '.url' <<< "$state")"
    smoke "$url" || die "Current Cloud Run /healthz is not reachable from this runner."

    gcloud auth configure-docker "$registry" --quiet
    digest="$(docker buildx imagetools inspect "$image:$RELEASE_TAG" --format '{{.Manifest.Digest}}')"
    mirrored="$(docker buildx imagetools inspect "$mirror:$RELEASE_TAG" --format '{{.Manifest.Digest}}')"
    [[ "$digest" =~ $digest_pattern && "$digest" == "$mirrored" ]] ||
      die "The release does not resolve to the same immutable digest in Artifact Registry and GHCR."

    manifest="$(docker buildx imagetools inspect "$image@$digest" --raw)"
    platform_digest="$(jq -er --arg digest "$digest" '
      if (.manifests | type) == "array" then
        [.manifests[] | select(.platform.os == "linux" and .platform.architecture == "amd64") | .digest]
        | select(length == 1) | .[0]
      elif .schemaVersion == 2 and (.config.digest | type == "string") then $digest else empty end
    ' <<< "$manifest")"
    [[ "$platform_digest" =~ $digest_pattern ]] || die "No unique linux/amd64 release manifest."

    labels="$(image_labels "$image@$digest")"
    jq -e --arg sha "$RELEASE_SHA" --arg version "${RELEASE_TAG#v}" --arg tag "$RELEASE_TAG" '
      .["org.opencontainers.image.source"] == "https://github.com/blairlabs/huia"
      and .["org.opencontainers.image.revision"] == $sha
      and (.["org.opencontainers.image.version"] == $tag or .["org.opencontainers.image.version"] == $version)
    ' <<< "$labels" > /dev/null || die "Release image labels do not match the published source and version."

    current_image="$(revision_image "$current_revision" | jq -r '.resolved')"
    [[ "$current_image" == "$image@"* && "${current_image#"$image@"}" =~ $digest_pattern ]] ||
      die "The serving revision does not resolve to an immutable image in the expected registry."
    current_sha="$(image_labels "$current_image" | jq -er '.["org.opencontainers.image.revision"]')"
    if [[ ! "$current_sha" =~ $sha_pattern ]] || ! git merge-base --is-ancestor "$current_sha" "$RELEASE_SHA"; then
      die "The release would move backwards or diverge from the currently serving source."
    fi

    printf 'digest=%s\nplatform_digest=%s\ngeneration=%s\nurl=%s\n' \
      "$digest" "$platform_digest" "$generation" "$url" >> "$GITHUB_OUTPUT"
    printf "Release %s (%s): \x60%s@%s\x60. Previously serving: \x60%s\x60 (\x60%s\x60).\n" \
      "$RELEASE_TAG" "$RELEASE_SHA" "$image" "$digest" "$current_revision" "$current_image" >> "$GITHUB_STEP_SUMMARY"
    ;;
  deploy)
    [[ "${CONVEX_DEPLOY_KEY:-}" == "prod:$convex|"* && -n "${CONVEX_DEPLOY_KEY#*|}" ]] ||
      die "Expected a deployment-scoped production key for $convex."
    [[ "${RELEASE_DIGEST:-}" =~ $digest_pattern && "${PLATFORM_DIGEST:-}" =~ $digest_pattern &&
       "${SERVICE_GENERATION:-}" =~ ^[1-9][0-9]*$ && "${SERVICE_URL:-}" =~ $url_pattern &&
       "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ && "${GITHUB_RUN_ATTEMPT:-}" =~ ^[0-9]+$ ]] ||
      die "Missing validated deployment inputs."
    before="$(service_state)" || die "The Cloud Run service no longer matches the preflight."
    [[ "$(jq -r '.generation' <<< "$before")" == "$SERVICE_GENERATION" &&
       "$(jq -r '.url' <<< "$before")" == "$SERVICE_URL" ]] ||
      die "The Cloud Run service changed since preflight."

    printf 'Deploying %s to Convex production %s before updating Cloud Run.\n' "$RELEASE_SHA" "$convex"
    if ! (cd "$release_dir" && unset CONVEX_DEPLOYMENT CONVEX_SELF_HOSTED_URL CONVEX_SELF_HOSTED_ADMIN_KEY CONVEX_PROVISION_HOST &&
      pnpm exec convex deploy --typecheck disable --codegen disable --message "$RELEASE_TAG $RELEASE_SHA (UOACYS run $GITHUB_RUN_ID)"); then
      die "Convex deploy failed; Cloud Run was not changed. Verify backend state before retrying."
    fi
    unset CONVEX_DEPLOY_KEY
    printf "Convex deployed to \x60%s\x60. No automatic backend rollback will be attempted.\n" "$convex" >> "$GITHUB_STEP_SUMMARY"
    trap 'echo "::error::Convex deployed but Cloud Run rollout or smoke check did not finish. See the recovery runbook." >&2' EXIT

    [[ "$(service_state)" == "$before" ]] || die "The Cloud Run service changed during the Convex deploy."
    suffix="rel-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
    expected="$service-$suffix"
    gcloud run services update "$service" "${run_flags[@]}" --image="$image@$RELEASE_DIGEST" --revision-suffix="$suffix"
    state="$(service_state)" || die "Cloud Run did not settle on a ready revision with the expected configuration."
    [[ "$(jq -r '.revision' <<< "$state")" == "$expected" &&
       "$(jq -r '.url' <<< "$state")" == "$SERVICE_URL" ]] ||
      die "The expected new Cloud Run revision is not serving all traffic."

    new_image="$(revision_image "$expected")"
    resolved="$(jq -r '.resolved' <<< "$new_image")"
    [[ "$(jq -r '.configured' <<< "$new_image")" == "$image@$RELEASE_DIGEST" &&
       ( "$resolved" == "$image@$RELEASE_DIGEST" || "$resolved" == "$image@$PLATFORM_DIGEST" ) ]] ||
      die "The new revision did not resolve to the verified release image."
    smoke "$SERVICE_URL" || die "The new Cloud Run revision failed /healthz."
    [[ "$(service_state)" == "$state" ]] || die "The serving revision changed during the smoke check."
    trap - EXIT
    printf "Cloud Run revision \x60%s\x60 is serving 100%% of traffic and passed /healthz.\n" "$expected" >> "$GITHUB_STEP_SUMMARY"
    ;;
  *) die "Usage: deploy-uoacys.sh prepare|deploy" ;;
esac
