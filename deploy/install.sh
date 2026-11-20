#!/usr/bin/env bash
set -euo pipefail

IMAGE=ghcr.io/blairlabs/huia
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
  cat >&2 <<EOF

Could not pull $IMAGE:$tag. The image is private, so log in to GitHub's registry first:

  1. Create a classic token with the read:packages and repo scopes:
     $TOKEN_URL
  2. Run: sudo docker login ghcr.io -u <your GitHub username>
     and paste the token as the password.
  3. Run this script again.
EOF
  exit 1
fi

install -d -m 700 "$HUIA_ROOT"
printf '%s\n' "$tag" >"$HUIA_ROOT/release"

cat >/usr/local/bin/huia <<'EOF'
#!/bin/sh
set -eu

HUIA_ROOT=/srv/huia
tag=$(cat "$HUIA_ROOT/release")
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
  --env HUIA_HOST_NAME="$(hostname)" \
  "ghcr.io/blairlabs/huia:$tag" "$@"
EOF
chmod 755 /usr/local/bin/huia

echo "Installed huia $tag. Starting setup."
exec /usr/local/bin/huia setup
