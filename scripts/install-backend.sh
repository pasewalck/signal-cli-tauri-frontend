#!/usr/bin/env bash
set -euo pipefail

BASE_URL="https://raw.githubusercontent.com/pasewalck/signal-cli-tauri-frontend/main/backend-example"
PORT="${API_PORT:-8881}"
SHOW_TOKEN=false
TARGET_DIR=""

while [[ $# -gt 0 ]]; do
    case "$1" in
        --port)
            if [[ $# -lt 2 ]]; then
                echo "Error: --port requires a value." >&2
                exit 1
            fi
            PORT="$2"
            shift 2
            ;;
        --port=*)
            PORT="${1#*=}"
            shift
            ;;
        --show-token)
            SHOW_TOKEN=true
            shift
            ;;
        -h|--help)
            echo "Usage: $0 [--port PORT] [--show-token] [install-dir]"
            exit 0
            ;;
        -*)
            echo "Error: unknown option: $1" >&2
            exit 1
            ;;
        *)
            if [[ -n "$TARGET_DIR" ]]; then
                echo "Error: unexpected argument: $1" >&2
                exit 1
            fi
            TARGET_DIR="$1"
            shift
            ;;
    esac
done

TARGET_DIR="${TARGET_DIR:-/opt/signal-cli-hub/backend}"

if [[ ! "$PORT" =~ ^[1-9][0-9]{0,4}$ ]] || (( PORT > 65535 )); then
    echo "Error: invalid port: $PORT" >&2
    exit 1
fi

if [[ "$EUID" -ne 0 ]]; then
    echo "Error: this script must be run as root." >&2
    exit 1
fi

command -v openssl >/dev/null 2>&1 || {
    echo "Error: openssl is required." >&2
    exit 1
}

command -v curl >/dev/null 2>&1 || {
    echo "Error: curl is required." >&2
    exit 1
}

command -v docker >/dev/null 2>&1 || {
    echo "Error: docker is required." >&2
    exit 1
}

docker compose version >/dev/null 2>&1 || {
    echo "Error: the Docker Compose plugin is required." >&2
    exit 1
}

if command -v systemctl >/dev/null 2>&1 \
    && [[ -d /run/systemd/system ]] \
    && systemctl cat docker.service >/dev/null 2>&1; then
    if ! systemctl is-enabled --quiet docker.service \
        || ! systemctl is-active --quiet docker.service; then
        read -r -p "Docker service is not enabled/running. Enable and start it now? [y/N] " REPLY || REPLY=""
        if [[ "$REPLY" =~ ^[Yy]([Ee][Ss])?$ ]]; then
            systemctl enable --now docker.service
        fi
    fi
fi

docker info >/dev/null 2>&1 || {
    echo "Error: the Docker daemon is not reachable." >&2
    exit 1
}

DOCKER_BIN="$(command -v docker)"

echo "Warning: this installer downloads files from a mutable branch without checksum or version pinning, overwrites files in $TARGET_DIR (including .env), and runs Docker Compose as root with the unpinned latest signal-cli image." >&2
read -r -p "Continue anyway? [y/N] " REPLY || REPLY=""
if [[ ! "$REPLY" =~ ^[Yy]([Ee][Ss])?$ ]]; then
    echo "Aborted." >&2
    exit 1
fi

mkdir -p "$TARGET_DIR"
TARGET_DIR="$(cd -- "$TARGET_DIR" && pwd)"

for file in docker-compose.yml nginx.conf example.env; do
    curl -fsSL "$BASE_URL/$file" -o "$TARGET_DIR/$file"
done

TOKEN="$(openssl rand -hex 32)"

ENV_FILE="$TARGET_DIR/.env"
(
    umask 077
    printf 'API_TOKEN=%s\nAPI_PORT=%s\n' "$TOKEN" "$PORT" > "$ENV_FILE"
)
chown root:root "$ENV_FILE"
chmod 600 "$ENV_FILE"

(
    cd "$TARGET_DIR"
    "$DOCKER_BIN" compose config --quiet
    "$DOCKER_BIN" compose up -d
)

echo "Backend installed to $TARGET_DIR"
if [[ "$SHOW_TOKEN" == true ]]; then
    echo "API token: $TOKEN"
else
    echo "API token saved to $ENV_FILE (hidden)."
    echo "Display it with: sudo sed -n 's/^API_TOKEN=//p' \"$ENV_FILE\""
fi
echo "Endpoint: http://127.0.0.1:$PORT"