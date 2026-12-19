#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
SOURCE_DIR="${REPO_DIR}/services/veyr-plugin-executor"
INSTALL_DIR="${VEYR_PLUGIN_EXECUTOR_DIR:-/opt/veyr-plugin-executor}"
PLUGIN_ROOT="${VEYR_PLUGIN_ROOT:-/opt/veyr/plugins}"
STATE_ROOT="${VEYR_PLUGIN_STATE_ROOT:-/var/lib/veyr-plugin-state}"
SERVICE_USER="${VEYR_PLUGIN_EXECUTOR_USER:-veyr-plugin}"
ENV_DIR="/etc/veyr"
ENV_FILE="${ENV_DIR}/plugin-executor.env"
SERVICE_FILE="/etc/systemd/system/veyr-plugin-executor.service"
PORT="${VEYR_PLUGIN_EXECUTOR_PORT:-8789}"
CADDYFILE="${CADDYFILE:-/etc/caddy/Caddyfile}"
PUBLIC_PREFIX="${VEYR_PLUGIN_EXECUTOR_PREFIX:-/plugin-executor}"
STATUS_FILE="${VEYR_PLUGIN_EXECUTOR_STATUS_FILE:-/root/VEYR-PLUGIN-EXECUTOR-STATUS.txt}"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "请用 root 运行：sudo bash scripts/veyr-plugin-executor-bootstrap.sh"
  exit 1
fi

if [[ ! -f "${SOURCE_DIR}/server.mjs" || ! -f "${SOURCE_DIR}/veyr-plugin-executor.service" ]]; then
  echo "缺少 Plugin Executor 源文件；请先更新 Veyr 仓库。" >&2
  exit 2
fi

echo "== Veyr Plugin Executor bootstrap =="

DEBIAN_FRONTEND=noninteractive apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
  bubblewrap ca-certificates curl nodejs python3 openssl >/dev/null

if ! id "${SERVICE_USER}" >/dev/null 2>&1; then
  useradd --system --user-group --home-dir "${STATE_ROOT}" --create-home --shell /usr/sbin/nologin "${SERVICE_USER}"
fi

install -d -m 0755 -o root -g root "${INSTALL_DIR}" "${ENV_DIR}"
install -d -m 0700 -o "${SERVICE_USER}" -g "${SERVICE_USER}" "${PLUGIN_ROOT}" "${STATE_ROOT}"
install -m 0755 -o root -g root "${SOURCE_DIR}/server.mjs" "${INSTALL_DIR}/server.mjs"
install -m 0644 -o root -g root "${SOURCE_DIR}/veyr-plugin-executor.service" "${SERVICE_FILE}"

TOKEN=""
if [[ -f "${ENV_FILE}" ]]; then
  TOKEN="$(awk -F= '$1=="VEYR_PLUGIN_EXECUTOR_TOKEN"{print substr($0,index($0,"=")+1)}' "${ENV_FILE}" | tail -n1 | tr -d '\r\n' || true)"
fi
if [[ "${#TOKEN}" -lt 24 ]]; then
  TOKEN="$(openssl rand -hex 32)"
fi

umask 077
cat > "${ENV_FILE}" <<EOF
VEYR_PLUGIN_EXECUTOR_HOST=127.0.0.1
VEYR_PLUGIN_EXECUTOR_PORT=${PORT}
VEYR_PLUGIN_EXECUTOR_TOKEN=${TOKEN}
VEYR_PLUGIN_ROOT=${PLUGIN_ROOT}
VEYR_PLUGIN_STATE_ROOT=${STATE_ROOT}
VEYR_PLUGIN_BWRAP=/usr/bin/bwrap
EOF
chmod 0600 "${ENV_FILE}"

node --check "${INSTALL_DIR}/server.mjs"

systemctl daemon-reload
systemctl enable veyr-plugin-executor.service >/dev/null
systemctl restart veyr-plugin-executor.service

wait_for_local_health() {
  local i
  for i in {1..20}; do
    if curl -fsS --max-time 2 "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  return 1
}

if ! wait_for_local_health; then
  echo "Plugin Executor 本地 health 未就绪。" >&2
  journalctl -u veyr-plugin-executor.service -n 80 --no-pager || true
  exit 3
fi

if ! curl -fsS --max-time 2 "http://127.0.0.1:${PORT}/health" | grep -q '"sandbox":"bubblewrap"'; then
  echo "Plugin Executor 已启动，但 bubblewrap 安全沙箱未就绪；脚本 hook 保持不可执行。" >&2
  exit 5
fi

PUBLIC_URL=""
PUBLIC_STATUS="未配置公网路由"
CADDY_BACKUP=""

if command -v caddy >/dev/null 2>&1 && [[ -f "${CADDYFILE}" ]]; then
  read -r SITE_LINE SITE_ADDR < <(
    awk '
      function count_char(s, ch,    i,n) {
        n=0
        for (i=1;i<=length(s);i++) if (substr(s,i,1)==ch) n++
        return n
      }
      BEGIN { depth=0 }
      {
        clean=$0
        sub(/#.*/, "", clean)
        opens=count_char(clean, "{")
        closes=count_char(clean, "}")
        if (depth==0 && clean ~ /{/ && clean !~ /^[[:space:]]*\{/ && clean !~ /^[[:space:]]*\(/) {
          header=clean
          sub(/\{.*/, "", header)
          gsub(/^[[:space:]]+|[[:space:]]+$/, "", header)
          split(header, parts, /[[:space:],]+/)
          if (parts[1] != "") { print NR, parts[1]; exit }
        }
        depth += opens - closes
      }
    ' "${CADDYFILE}"
  )

  MEDIA_HOST="${VEYR_MEDIA_HOST:-${SITE_ADDR:-}}"
  MEDIA_HOST="${MEDIA_HOST#https://}"
  MEDIA_HOST="${MEDIA_HOST#http://}"
  MEDIA_HOST="${MEDIA_HOST%%/*}"
  MEDIA_HOST="${MEDIA_HOST%%,*}"

  if [[ -n "${SITE_LINE:-}" && -n "${MEDIA_HOST}" && "${MEDIA_HOST}" != ":443" && "${MEDIA_HOST}" != ":80" && "${MEDIA_HOST}" != "localhost" ]]; then
    CADDY_BACKUP="${CADDYFILE}.plugin-executor-$(date +%Y%m%d-%H%M%S).bak"
    cp "${CADDYFILE}" "${CADDY_BACKUP}"

    prefix="${PUBLIC_PREFIX%/}"
    escaped_prefix="$(printf '%s' "${prefix}" | sed 's#[.[\*^$()+?{|\\]#\\&#g')"

    if grep -qF "handle_path ${prefix}/*" "${CADDYFILE}"; then
      sed -i "/handle_path ${escaped_prefix}\/\*/,/}/ s#reverse_proxy[[:space:]].*#        reverse_proxy 127.0.0.1:${PORT}#" "${CADDYFILE}"
    else
      sed -i "${SITE_LINE}a\\
    handle_path ${prefix}/* {\\
        reverse_proxy 127.0.0.1:${PORT}\\
    }" "${CADDYFILE}"
    fi

    if ! caddy validate --config "${CADDYFILE}"; then
      cp "${CADDY_BACKUP}" "${CADDYFILE}"
      echo "Caddy 校验失败，已恢复备份：${CADDY_BACKUP}" >&2
      exit 4
    fi

    systemctl reload caddy
    PUBLIC_URL="https://${MEDIA_HOST}${prefix}"
    if curl -fsS --max-time 12 "${PUBLIC_URL}/health" >/dev/null 2>&1; then
      PUBLIC_STATUS="OK"
    else
      PUBLIC_STATUS="本地 executor 正常；公网 health 尚未从 VPS 自检成功"
    fi
  fi
fi

cat > "${STATUS_FILE}" <<EOF
Veyr Plugin Executor
Service: veyr-plugin-executor.service
Local URL: http://127.0.0.1:${PORT}
Public URL: ${PUBLIC_URL}
Public status: ${PUBLIC_STATUS}
Supabase secret VEYR_PLUGIN_EXECUTOR_URL=${PUBLIC_URL}
Supabase secret VEYR_PLUGIN_EXECUTOR_TOKEN=${TOKEN}
Caddy backup: ${CADDY_BACKUP}
EOF
chmod 0600 "${STATUS_FILE}"

SYNCED="no"
if [[ -n "${PUBLIC_URL}" ]] && command -v supabase >/dev/null 2>&1 && [[ -n "${SUPABASE_PROJECT_REF:-}" && -n "${SUPABASE_ACCESS_TOKEN:-}" ]]; then
  tmp_env="$(mktemp)"
  trap 'rm -f "${tmp_env}"' EXIT
  chmod 0600 "${tmp_env}"
  cat > "${tmp_env}" <<EOF
VEYR_PLUGIN_EXECUTOR_URL=${PUBLIC_URL}
VEYR_PLUGIN_EXECUTOR_TOKEN=${TOKEN}
EOF
  if supabase secrets set --project-ref "${SUPABASE_PROJECT_REF}" --env-file "${tmp_env}"; then
    SYNCED="yes"
  fi
fi

echo
echo "===== VEYR PLUGIN EXECUTOR READY ====="
echo "Local health: OK · 127.0.0.1:${PORT}"
echo "Public health: ${PUBLIC_STATUS}"
echo "Service: active"
echo "Status card: ${STATUS_FILE}"
if [[ "${SYNCED}" == "yes" ]]; then
  echo "Supabase Edge secrets: synced"
elif [[ -n "${PUBLIC_URL}" ]]; then
  echo "Supabase Edge secrets: 还未自动同步。"
  echo "如果这台 VPS 已配置 SUPABASE_PROJECT_REF + SUPABASE_ACCESS_TOKEN，再运行本脚本会自动同步。"
  echo "需要手工同步时，root-only 的 URL/token 已写在：${STATUS_FILE}"
else
  echo "公网路由未自动建立；executor 目前仅监听 loopback。"
  echo "已有 Caddy 域名时，可用 VEYR_MEDIA_HOST=你的域名 重跑本脚本。"
fi
