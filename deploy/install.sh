#!/usr/bin/env bash
set -euo pipefail

IMAGE="${HUIA_IMAGE:-ghcr.io/blairlabs/huia}"
HUIA_ROOT=/srv/huia
TOKEN_URL="https://github.com/settings/tokens/new?scopes=read:packages,repo&description=Huia%20server"

tag="${1:-}"

if [ -z "$tag" ]; then
  echo "Usage: sudo bash install.sh <tag>, for example: sudo bash install.sh v0.1.0" >&2
  exit 1
fi

if [ "$(id -u)" -ne 0 ]; then
  echo "Run this as root: sudo bash install.sh $tag" >&2
  exit 1
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "Installing Docker with https://get.docker.com"
  curl -fsSL https://get.docker.com | sh
fi

if ! docker pull "$IMAGE:$tag"; then
  cat >&2 <<MESSAGE

Could not pull $IMAGE:$tag. The image is private, so log in to GitHub's registry first:

  1. Create a classic token with the read:packages and repo scopes:
     $TOKEN_URL
  2. Run: sudo docker login ghcr.io -u <your GitHub username>
     and paste the token as the password.
  3. Run this script again.
MESSAGE
  exit 1
fi

digest=$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$IMAGE:$tag" |
  sed -n "s|^$IMAGE@||p" | head -n 1)

if [ -z "$digest" ]; then
  echo "Could not read the digest of $IMAGE:$tag." >&2
  exit 1
fi

install -d -m 700 "$HUIA_ROOT"
printf '%s@%s\n' "$tag" "$digest" >"$HUIA_ROOT/release"
chmod 600 "$HUIA_ROOT/release"

{
  printf '#!/bin/sh\nset -eu\n\nHUIA_IMAGE=%s\nHUIA_ROOT=%s\n' "$IMAGE" "$HUIA_ROOT"
  cat <<'WRAPPER'
release=$(cat "$HUIA_ROOT/release")
tty_flag=""

if [ -t 0 ] && [ -t 1 ]; then
  tty_flag="-t"
fi

exec docker run --rm -i $tty_flag \
  --user root \
  --entrypoint huia \
  --volume /var/run/docker.sock:/var/run/docker.sock \
  --volume "$HUIA_ROOT:$HUIA_ROOT" \
  --volume "${DOCKER_CONFIG:-$HOME/.docker}:/root/.docker:ro" \
  --env HUIA_ROOT="$HUIA_ROOT" \
  --env HUIA_IMAGE="$HUIA_IMAGE" \
  --env HUIA_HOST_NAME="$(hostname)" \
  "$HUIA_IMAGE:$release" "$@"
WRAPPER
} >/usr/local/bin/huia
chmod 755 /usr/local/bin/huia

echo "Installed huia $tag. Starting setup."
exec /usr/local/bin/huia setup
