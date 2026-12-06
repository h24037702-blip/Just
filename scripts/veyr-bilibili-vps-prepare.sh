#!/usr/bin/env bash
set -euo pipefail

CADDYFILE="${CADDYFILE:-/etc/caddy/Caddyfile}"
ROOT_DIR="${VEYR_MEDIA_DIR:-/opt/veyr-media}"
BILI_DIR="${ROOT_DIR}/bilibili-agent-mcp"
BILI_PORT="${VEYR_BILI_PORT:-8788}"
TOKEN_FILE="${BILIBILI_MCP_TOKEN_FILE:-${ROOT_DIR}/.bilibili-agent-mcp/token}"
ENV_FILE="${BILI_DIR}/.env"
REGISTRY_FILE="${VEYR_BILI_REGISTRY_FILE:-/root/VEYR-BILIBILI-REGISTRY.txt}"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "请用 root 运行：bash scripts/veyr-bilibili-vps-prepare.sh"
  exit 1
fi

if ! command -v caddy >/dev/null 2>&1 || [[ ! -f "${CADDYFILE}" ]]; then
  echo "没有找到可用的 Caddy / ${CADDYFILE}；没有改配置。" >&2
  exit 2
fi

if [[ ! -f "${TOKEN_FILE}" ]]; then
  echo "没有找到 Bilibili MCP token：${TOKEN_FILE}" >&2
  echo "先运行 scripts/veyr-bilibili-vps-install.sh，并确认 veyr-bilibili-mcp 已启动。" >&2
  exit 3
fi

TOKEN="$(tr -d '\r\n' < "${TOKEN_FILE}")"
if [[ "${#TOKEN}" -lt 16 ]]; then
  echo "Bilibili MCP token 看起来无效；没有改 Caddy。" >&2
  exit 4
fi

# Find the first top-level Caddy site block. A bare global-options block { ... }
# is skipped, as are named snippets such as (common) { ... }.
read -r SITE_LINE SITE_ADDR < <(
  awk '
    function count_char(s, ch,    i,n) {
      n=0
      for (i=1;i<=length(s);i++) if (substr(s,i,1)==ch) n++
      return n
    }
    BEGIN { depth=0 }
    {
      raw=$0
      clean=$0
      sub(/#.*/, "", clean)
      opens=count_char(clean, "{")
      closes=count_char(clean, "}")
      if (depth==0 && clean ~ /{/ && clean !~ /^[[:space:]]*\{/ && clean !~ /^[[:space:]]*\(/) {
        header=clean
        sub(/\{.*/, "", header)
        gsub(/^[[:space:]]+|[[:space:]]+$/, "", header)
        split(header, parts, /[[:space:],]+/)
        if (parts[1] != "") {
          print NR, parts[1]
          exit
        }
      }
      depth += opens - closes
    }
  ' "${CADDYFILE}"
)

if [[ -z "${SITE_LINE:-}" || -z "${SITE_ADDR:-}" ]]; then
  echo "没有从 Caddyfile 自动识别到顶层 HTTPS 站点；没有改配置。" >&2
  echo "可以临时指定 VEYR_MEDIA_HOST=你的域名 后再运行。" >&2
  exit 5
fi

MEDIA_HOST="${VEYR_MEDIA_HOST:-${SITE_ADDR}}"
MEDIA_HOST="${MEDIA_HOST#https://}"
MEDIA_HOST="${MEDIA_HOST#http://}"
MEDIA_HOST="${MEDIA_HOST%%/*}"
MEDIA_HOST="${MEDIA_HOST%%,*}"

if [[ -z "${MEDIA_HOST}" || "${MEDIA_HOST}" == ":443" || "${MEDIA_HOST}" == ":80" || "${MEDIA_HOST}" == "localhost" ]]; then
  echo "自动识别到的站点地址不能作为公开域名：${MEDIA_HOST:-empty}" >&2
  echo "用 VEYR_MEDIA_HOST=你的现有 HTTPS 域名 再运行；没有改配置。" >&2
  exit 6
fi

wait_for_bili_health() {
  local attempts="${1:-20}"
  local i
  for ((i=1; i<=attempts; i++)); do
    if curl -fsS --max-time 2 "http://127.0.0.1:${BILI_PORT}/health" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  return 1
}

if ! systemctl is-active --quiet veyr-bilibili-mcp.service; then
  echo "veyr-bilibili-mcp 当前未运行，尝试启动。"
  systemctl enable --now veyr-bilibili-mcp.service
fi

if ! wait_for_bili_health 20; then
  echo "Bilibili MCP 本地 health 在 20 秒内仍未就绪：127.0.0.1:${BILI_PORT}" >&2
  echo "查看：journalctl -u veyr-bilibili-mcp -n 80 --no-pager" >&2
  exit 7
fi

# Keep file links correct when the upstream is mounted under /bili.
PUBLIC_URL="https://${MEDIA_HOST}/bili"
if [[ -f "${ENV_FILE}" ]]; then
  if grep -q '^BILIBILI_MCP_PUBLIC_URL=' "${ENV_FILE}"; then
    sed -i "s#^BILIBILI_MCP_PUBLIC_URL=.*#BILIBILI_MCP_PUBLIC_URL=${PUBLIC_URL}#" "${ENV_FILE}"
  else
    printf '\nBILIBILI_MCP_PUBLIC_URL=%s\n' "${PUBLIC_URL}" >> "${ENV_FILE}"
  fi
fi

backup="${CADDYFILE}.bili-$(date +%Y%m%d-%H%M%S).bak"
cp "${CADDYFILE}" "${backup}"

if grep -q 'handle_path /bili/\*' "${CADDYFILE}"; then
  sed -i '/handle_path \/bili\/\*/,/}/ s#reverse_proxy[[:space:]].*#        reverse_proxy 127.0.0.1:'"${BILI_PORT}"'#' "${CADDYFILE}"
else
  sed -i "${SITE_LINE}a\\
    handle_path /bili/* {\\
        reverse_proxy 127.0.0.1:${BILI_PORT}\\
    }" "${CADDYFILE}"
fi

if ! caddy validate --config "${CADDYFILE}"; then
  cp "${backup}" "${CADDYFILE}"
  echo "Caddy 校验失败，已恢复备份：${backup}" >&2
  exit 8
fi

systemctl reload caddy
systemctl restart veyr-bilibili-mcp.service

if ! wait_for_bili_health 20; then
  echo "重启后 Bilibili MCP 在 20 秒内仍未就绪。" >&2
  echo "查看：journalctl -u veyr-bilibili-mcp -n 80 --no-pager" >&2
  exit 9
fi

PUBLIC_HEALTH="https://${MEDIA_HOST}/bili/health"
if curl -fsS --max-time 12 "${PUBLIC_HEALTH}" >/dev/null; then
  PUBLIC_STATUS="OK"
else
  PUBLIC_STATUS="未从 VPS 自检成功；请检查 DNS/TLS/Caddy，但本地 MCP 已正常。"
fi

cat > "${REGISTRY_FILE}" <<EOF
Veyr External MCP Registry · Bilibili
Name: Bilibili MCP
Slug: bilibili
Endpoint: https://${MEDIA_HOST}/bili/mcp
Credential header: Authorization
Credential value: Bearer ${TOKEN}
Enabled: yes
EOF
chmod 600 "${REGISTRY_FILE}"

echo
echo "== Bilibili MCP ready =="
echo "Local health: OK · 127.0.0.1:${BILI_PORT}"
echo "Public health: ${PUBLIC_STATUS}"
echo "Caddy backup: ${backup}"
echo "Registry card saved root-only: ${REGISTRY_FILE}"
echo
echo "Veyr → 设置 → External MCP Registry → Bilibili MCP："
echo "  Endpoint: https://${MEDIA_HOST}/bili/mcp"
echo "  Credential header: Authorization"
echo "  Credential value: Bearer <token>"
echo
echo "token 不需要放进 URL。需要复制凭据时，在 VPS 本机运行："
echo "  cat ${REGISTRY_FILE}"
