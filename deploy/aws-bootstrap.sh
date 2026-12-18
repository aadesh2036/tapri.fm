#!/usr/bin/env bash
# Idempotent Amazon Linux 2023 EC2 bootstrap script for TAPRI.FM backend + Caddy.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
ENV_FILE="${APP_DIR}/.env"

if [[ "${EUID}" -eq 0 ]]; then
  SUDO=""
else
  SUDO="sudo"
fi

RUN_USER="$(id -un)"
RUN_HOME="${HOME}"

get_env_value() {
  local key="$1"
  local line
  line="$(grep -E "^[[:space:]]*(export[[:space:]]+)?${key}=" "${ENV_FILE}" | tail -n 1 || true)"
  if [[ -z "${line}" ]]; then
    return 0
  fi
  local val="${line#*=}"
  val="${val%$'\r'}"
  val="$(printf '%s' "${val}" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')"
  if [[ "${val}" =~ ^\"(.*)\"$ ]]; then
    val="${BASH_REMATCH[1]}"
  elif [[ "${val}" =~ ^\'(.*)\'$ ]]; then
    val="${BASH_REMATCH[1]}"
  fi
  printf '%s' "${val}"
}

validate_env() {
  if [[ ! -f "${ENV_FILE}" ]]; then
    echo "ERROR: ${ENV_FILE} not found. Copy .env.example to .env and configure production values first." >&2
    exit 1
  fi

  local jwt_secret jwt_lower
  jwt_secret="$(get_env_value JWT_SECRET)"
  if [[ -z "${jwt_secret}" ]]; then
    echo "ERROR: JWT_SECRET is missing in ${ENV_FILE}." >&2
    exit 1
  fi

  jwt_lower="$(printf '%s' "${jwt_secret}" | tr '[:upper:]' '[:lower:]')"
  if [[ "${jwt_lower}" == *"dev-only"* ]] || [[ "${jwt_lower}" == *"change-in-production"* ]] || [[ "${jwt_lower}" == *"changeme"* ]]; then
    echo "ERROR: JWT_SECRET in ${ENV_FILE} uses a placeholder value. Generate one with: openssl rand -hex 32" >&2
    exit 1
  fi

  if [[ "${#jwt_secret}" -lt 32 ]]; then
    echo "ERROR: JWT_SECRET in ${ENV_FILE} must be at least 32 characters (found ${#jwt_secret}). Generate one with: openssl rand -hex 32" >&2
    exit 1
  fi

  echo "[bootstrap] Validated .env configuration and JWT_SECRET strength."
}

configure_nofile_limits() {
  echo "[bootstrap] Configuring file descriptor limit (65535)..."
  ${SUDO} mkdir -p /etc/security/limits.d /etc/systemd/system.conf.d

  cat <<'EOF' | ${SUDO} tee /etc/security/limits.d/99-tapri-fm.conf >/dev/null
* soft nofile 65535
* hard nofile 65535
root soft nofile 65535
root hard nofile 65535
EOF

  cat <<'EOF' | ${SUDO} tee /etc/systemd/system.conf.d/99-tapri-nofile.conf >/dev/null
[Manager]
DefaultLimitNOFILE=65535
EOF

  ulimit -n 65535 2>/dev/null || true
}

install_dependencies() {
  if ! command -v curl >/dev/null 2>&1; then
    echo "[bootstrap] Installing curl-minimal..."
    ${SUDO} dnf install -y curl-minimal
  fi

  local need_node20="true"
  if command -v node >/dev/null 2>&1; then
    local node_major
    node_major="$(node -v | sed -E 's/^v([0-9]+).*/\1/')"
    if [[ "${node_major}" -ge 20 ]]; then
      need_node20="false"
      echo "[bootstrap] Node.js $(node -v) already installed."
    fi
  fi
  if [[ "${need_node20}" == "true" ]]; then
    echo "[bootstrap] Installing Node.js 20 on Amazon Linux 2023..."
    ${SUDO} dnf install -y nodejs20
  fi

  if ! command -v pm2 >/dev/null 2>&1; then
    echo "[bootstrap] Installing PM2 globally..."
    ${SUDO} npm install -g pm2
  else
    echo "[bootstrap] PM2 $(pm2 -v) already installed."
  fi

  if ! command -v caddy >/dev/null 2>&1; then
    echo "[bootstrap] Installing Caddy on Amazon Linux 2023..."
    ${SUDO} dnf install -y dnf-plugins-core
    ${SUDO} dnf copr enable -y @caddy/caddy "epel-9-$(uname -m)"
    ${SUDO} dnf install -y caddy
  else
    echo "[bootstrap] Caddy $(caddy version) already installed."
  fi
}

build_workspaces() {
  echo "[bootstrap] Installing npm workspace dependencies and building..."
  cd "${APP_DIR}"
  npm ci
  npm run build

  if [[ ! -f "${APP_DIR}/backend/dist/backend/src/server.js" ]]; then
    echo "ERROR: Expected compiled server not found at backend/dist/backend/src/server.js" >&2
    exit 1
  fi
}

start_pm2() {
  mkdir -p "${APP_DIR}/logs"

  if pm2 describe tapri-backend >/dev/null 2>&1; then
    echo "[bootstrap] Restarting tapri-backend via PM2..."
    pm2 restart "${APP_DIR}/deploy/ecosystem.config.cjs" --env production --update-env
  else
    echo "[bootstrap] Starting tapri-backend via PM2..."
    pm2 start "${APP_DIR}/deploy/ecosystem.config.cjs" --env production
  fi

  if ! systemctl is-enabled "pm2-${RUN_USER}" >/dev/null 2>&1; then
    echo "[bootstrap] Registering PM2 systemd startup service for ${RUN_USER}..."
    ${SUDO} env "PATH=${PATH}" "$(command -v pm2)" startup systemd -u "${RUN_USER}" --hp "${RUN_HOME}"
  fi

  if [[ -f "/etc/systemd/system/pm2-${RUN_USER}.service" ]]; then
    ${SUDO} mkdir -p "/etc/systemd/system/pm2-${RUN_USER}.service.d"
    cat <<'EOF' | ${SUDO} tee "/etc/systemd/system/pm2-${RUN_USER}.service.d/override.conf" >/dev/null
[Service]
LimitNOFILE=65535
EOF
  fi

  pm2 save
}

start_caddy() {
  local tapri_domain
  tapri_domain="${TAPRI_DOMAIN:-$(get_env_value TAPRI_DOMAIN)}"

  ${SUDO} mkdir -p /etc/caddy /etc/systemd/system/caddy.service.d
  ${SUDO} install -m 0644 "${APP_DIR}/deploy/Caddyfile" /etc/caddy/Caddyfile

  {
    echo "[Service]"
    echo "LimitNOFILE=65535"
    if [[ -n "${tapri_domain}" ]]; then
      echo "Environment=\"TAPRI_DOMAIN=${tapri_domain}\""
    fi
  } | ${SUDO} tee /etc/systemd/system/caddy.service.d/override.conf >/dev/null

  if [[ -z "${tapri_domain}" ]]; then
    echo "[bootstrap] WARNING: TAPRI_DOMAIN is unset; Caddy will use fallback tapri.example.com." >&2
    ${SUDO} caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
  else
    ${SUDO} env "TAPRI_DOMAIN=${tapri_domain}" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
  fi

  ${SUDO} systemctl daemon-reload
  ${SUDO} systemctl enable caddy
  if ${SUDO} systemctl is-active --quiet caddy; then
    echo "[bootstrap] Reloading Caddy..."
    ${SUDO} systemctl reload caddy
  else
    echo "[bootstrap] Starting Caddy..."
    ${SUDO} systemctl start caddy
  fi
}

verify_health() {
  echo "[bootstrap] Verifying backend healthcheck..."
  local attempt health_json
  for attempt in $(seq 1 15); do
    if health_json="$(curl -fsS http://127.0.0.1:3001/health 2>/dev/null)"; then
      echo "[bootstrap] Healthcheck OK (attempt ${attempt}): ${health_json}"
      return 0
    fi
    sleep 1
  done

  echo "ERROR: Backend healthcheck failed at http://127.0.0.1:3001/health" >&2
  pm2 logs tapri-backend --lines 40 --nostream || true
  exit 1
}

validate_env
configure_nofile_limits
install_dependencies
build_workspaces
start_pm2
start_caddy
verify_health

echo "[bootstrap] TAPRI.FM EC2 bootstrap complete."
