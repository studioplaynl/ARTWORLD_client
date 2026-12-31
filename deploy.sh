#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

DRY_RUN=false
SKIP_BUILD=false

usage() {
  cat <<'EOF'
Usage: ./deploy.sh [options]

Builds and tests ARTWORLD_client locally, then uploads public/ to the remote server.

Options:
  --dry-run     Run local tests and build, then simulate rsync without modifying remote
  --skip-build  Skip local tests and build (upload existing public/ directory)
  -h, --help    Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    --skip-build)
      SKIP_BUILD=true
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Error: Unknown option '$1'" >&2
      usage >&2
      exit 1
      ;;
  esac
done

load_deploy_env() {
  local env_file="$1"
  [[ -f "$env_file" ]] || return 0
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line#"${line%%[![:space:]]*}"}"
    [[ -z "$line" || "$line" == \#* ]] && continue
    if [[ "$line" =~ ^(DEPLOY_[A-Za-z0-9_]+)[[:space:]]*=[[:space:]]*(.*)$ ]]; then
      local key="${BASH_REMATCH[1]}"
      local val="${BASH_REMATCH[2]}"
      val="${val%"${val##*[![:space:]]}"}"
      if [[ ${#val} -ge 2 && "${val:0:1}" == "'" && "${val: -1}" == "'" ]]; then
        val="${val:1:${#val}-2}"
      elif [[ ${#val} -ge 2 && "${val:0:1}" == '"' && "${val: -1}" == '"' ]]; then
        val="${val:1:${#val}-2}"
      fi
      export "$key=$val"
    fi
  done < "$env_file"
}

load_deploy_env "$SCRIPT_DIR/.env"
load_deploy_env "$SCRIPT_DIR/.env.deploy"

DEPLOY_PORT="${DEPLOY_PORT:-22}"
DEPLOY_BUILD_SCRIPT="${DEPLOY_BUILD_SCRIPT:-build_artworld}"

for req in DEPLOY_HOST DEPLOY_USER DEPLOY_REMOTE_DIR; do
  if [[ -z "${!req:-}" ]]; then
    echo "Error: Missing required variable '$req'. Configure it in .env.deploy." >&2
    exit 1
  fi
done

SSH_OPTS=(-p "$DEPLOY_PORT" -o StrictHostKeyChecking=accept-new)
if [[ -n "${DEPLOY_SSH_KEY:-}" ]]; then
  SSH_OPTS+=(-i "$DEPLOY_SSH_KEY" -o IdentitiesOnly=yes)
fi

AUTH_MODE=""
if ssh "${SSH_OPTS[@]}" -o BatchMode=yes -o ConnectTimeout=5 "${DEPLOY_USER}@${DEPLOY_HOST}" true >/dev/null 2>&1; then
  AUTH_MODE="key"
elif [[ -n "${DEPLOY_PASSWORD:-}" ]]; then
  if command -v sshpass >/dev/null 2>&1; then
    AUTH_MODE="sshpass"
  elif command -v expect >/dev/null 2>&1; then
    AUTH_MODE="expect"
  else
    echo "Error: Password auth requires 'sshpass' or 'expect' (or configure SSH key auth)." >&2
    exit 1
  fi
else
  echo "Error: SSH key auth failed and DEPLOY_PASSWORD is not set in .env.deploy." >&2
  exit 1
fi

run_with_auth() {
  case "$AUTH_MODE" in
    key)
      "$@"
      ;;
    sshpass)
      SSHPASS="$DEPLOY_PASSWORD" sshpass -e "$@"
      ;;
    expect)
      DEPLOY_PASSWORD="$DEPLOY_PASSWORD" expect <(cat <<'EXPECT_EOF'
        log_user 1
        set timeout -1
        spawn -noecho {*}$argv
        expect {
          -re "(?i)password:" {
            send -- "$env(DEPLOY_PASSWORD)\r"
            exp_continue
          }
          eof
        }
        lassign [wait] pid spawnid os_error exit_code
        if {$os_error != 0} {
          exit 1
        }
        exit $exit_code
EXPECT_EOF
      ) "$@"
      ;;
  esac
}

if [[ "$SKIP_BUILD" == false ]]; then
  echo "==> Running local tests and production build (npm run $DEPLOY_BUILD_SCRIPT)..."
  npm run "$DEPLOY_BUILD_SCRIPT"
else
  echo "==> Skipping local tests and build (--skip-build)"
fi

for required_file in public/index.html public/index.js public/index.css; do
  if [[ ! -s "$SCRIPT_DIR/$required_file" ]]; then
    echo "Error: Expected build artifact '$required_file' is missing or empty." >&2
    exit 1
  fi
done

RSYNC_SSH="ssh -p ${DEPLOY_PORT} -o StrictHostKeyChecking=accept-new"
if [[ -n "${DEPLOY_SSH_KEY:-}" ]]; then
  RSYNC_SSH+=" -i ${DEPLOY_SSH_KEY} -o IdentitiesOnly=yes"
fi

RSYNC_ARGS=(
  -azc
  --delete
  --human-readable
  --itemize-changes
  --exclude '.DS_Store'
  --chmod=Du=rwx,Dg=rx,Do=rx,Fu=rw,Fg=r,Fo=r
  -e "$RSYNC_SSH"
)

if [[ "$DRY_RUN" == true ]]; then
  RSYNC_ARGS+=(--dry-run)
  echo "==> [DRY RUN] Simulating upload of public/ -> ${DEPLOY_USER}@${DEPLOY_HOST}:${DEPLOY_REMOTE_DIR}/"
else
  echo "==> Ensuring remote directory ${DEPLOY_REMOTE_DIR} exists..."
  run_with_auth ssh "${SSH_OPTS[@]}" "${DEPLOY_USER}@${DEPLOY_HOST}" "mkdir -p '${DEPLOY_REMOTE_DIR}'"
  echo "==> Uploading public/ -> ${DEPLOY_USER}@${DEPLOY_HOST}:${DEPLOY_REMOTE_DIR}/"
fi

run_with_auth rsync "${RSYNC_ARGS[@]}" "$SCRIPT_DIR/public/" "${DEPLOY_USER}@${DEPLOY_HOST}:${DEPLOY_REMOTE_DIR}/"

if [[ "$DRY_RUN" == false && -n "${DEPLOY_VERIFY_URL:-}" ]]; then
  echo "==> Verifying live site at ${DEPLOY_VERIFY_URL}..."
  if curl -fsSL --max-time 15 "$DEPLOY_VERIFY_URL" | grep -q 'index\.js'; then
    echo "==> Client deploy verified successfully!"
  else
    echo "Warning: Uploaded files, but live verification check at ${DEPLOY_VERIFY_URL} did not find index.js." >&2
    exit 1
  fi
else
  echo "==> Done."
fi
