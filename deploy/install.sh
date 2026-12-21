#!/usr/bin/env bash
set -euo pipefail

IMAGE="${HUIA_IMAGE:-ghcr.io/blairlabs/huia}"
HUIA_ROOT=/srv/huia
DOCKER_KEY_FINGERPRINT=9DC858229FC7DD38854AE2D88D81803C0EBFCD88
DOCKER_KEYRING=/etc/apt/keyrings/docker.asc
DOCKER_SOURCES=/etc/apt/sources.list.d/docker.sources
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

docker_unsupported() {
  cat >&2 <<MESSAGE
Docker is not installed, and this script only installs it on Debian or Ubuntu.

Install Docker Engine for your distribution, following https://docs.docker.com/engine/install/
then run this script again.
MESSAGE
  exit 1
}

key_file=

install_docker() {
  local family codename
  [ -r /etc/os-release ] || docker_unsupported

  family=$(
    # shellcheck source=/dev/null
    . /etc/os-release
    for id in "${ID:-}" ${ID_LIKE:-}; do
      case "$id" in
        ubuntu | debian)
          echo "$id"
          break
          ;;
      esac
    done
  )
  [ -n "$family" ] || docker_unsupported

  codename=$(
    # shellcheck source=/dev/null
    . /etc/os-release
    if [ "$family" = ubuntu ]; then
      echo "${UBUNTU_CODENAME:-${VERSION_CODENAME:-}}"
    else
      echo "${VERSION_CODENAME:-}"
    fi
  )
  if [ -z "$codename" ]; then
    echo "Could not read the release codename from /etc/os-release." >&2
    exit 1
  fi

  echo "Installing Docker Engine from Docker's apt repository for $family $codename"
  apt-get update
  apt-get install -y ca-certificates curl gnupg

  key_file=$(mktemp)
  trap 'rm -f "$key_file"' EXIT
  curl -fsSL "https://download.docker.com/linux/$family/gpg" -o "$key_file"

  if [ "$(gpg --show-keys --with-colons "$key_file" | awk -F: '$1 == "pub" { n++ } END { print n + 0 }')" -ne 1 ] ||
    [ "$(gpg --show-keys --with-colons "$key_file" | awk -F: '$1 == "fpr" { print $10; exit }')" != "$DOCKER_KEY_FINGERPRINT" ]; then
    echo "Docker's signing key does not have the expected fingerprint $DOCKER_KEY_FINGERPRINT. Nothing was installed." >&2
    exit 1
  fi

  install -m 0755 -d /etc/apt/keyrings
  install -m 0644 "$key_file" "$DOCKER_KEYRING"
  cat >"$DOCKER_SOURCES" <<SOURCES
Types: deb
URIs: https://download.docker.com/linux/$family
Suites: $codename
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: $DOCKER_KEYRING
SOURCES

  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
}

if ! command -v docker >/dev/null 2>&1; then
  install_docker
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
exec /usr/local/bin/huia setup </dev/tty
