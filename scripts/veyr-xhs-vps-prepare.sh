#!/usr/bin/env bash
set -euo pipefail

CADDYFILE="${CADDYFILE:-/etc/caddy/Caddyfile}"
XHS_PORT="${VEYR_XHS_LOCAL_PORT:-18061}"
REGISTRY_FILE="${VEYR_XHS_REGISTRY_FILE:-/root/VEYR-XHS-LOCAL-REGISTRY.txt}"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "请用 root 运行：bash scripts/veyr-xhs-vps-prepare.sh"
  exit 1
fi

if ! command -v caddy >/dev/null 2>&1 || [[ ! -f "${CADDYFILE}" ]]; then
  echo "没有找到可用的 Caddy / ${CADDYFILE}；没有改配置。" >&2
  exit 2
fi

if ! curl -fsS --max-time 5 "http://127.0.0.1:${XHS_PORT}/healthz" >/dev/null; then
  echo "没有检测到电脑反向 SSH 隧道：VPS 127.0.0.1:${XHS_PORT}/healthz 不通。" >&2
  echo "请保持电脑上的小红书桥窗口和 reverse SSH 隧道窗口都打开。" >&2
  exit 3
fi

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
  exit 4
fi

MEDIA_HOST="${VEYR_MEDIA_HOST:-${SITE_ADDR}}"
MEDIA_HOST="${MEDIA_HOST#https://}"
MEDIA_HOST="${MEDIA_HOST#http://}"
MEDIA_HOST="${MEDIA_HOST%%/*}"
MEDIA_HOST="${MEDIA_HOST%%,*}"

if [[ -z "${MEDIA_HOST}" || "${MEDIA_HOST}" == ":443" || "${MEDIA_HOST}" == ":80" || "${MEDIA_HOST}" == "localhost" ]]; then
  echo "自动识别到的站点地址不能作为公开域名：${MEDIA_HOST:-empty}" >&2
  exit 5
fi

backup="${CADDYFILE}.xhs-local-$(date +%Y%m%d-%H%M%S).bak"
cp "${CADDYFILE}" "${backup}"

if grep -q 'handle_path /xhs-local/\*' "${CADDYFILE}"; then
  sed -i '/handle_path \/xhs-local\/\*/,/}/ s#reverse_proxy[[:space:]].*#        reverse_proxy 127.0.0.1:'"${XHS_PORT}"'#' "${CADDYFILE}"
else
  sed -i "${SITE_LINE}a\\
    handle_path /xhs-local/* {\\
        reverse_proxy 127.0.0.1:${XHS_PORT}\\
    }" "${CADDYFILE}"
fi

if ! caddy validate --config "${CADDYFILE}"; then
  cp "${backup}" "${CADDYFILE}"
  echo "Caddy 校验失败，已恢复备份：${backup}" >&2
  exit 6
fi

systemctl reload caddy

PUBLIC_HEALTH="https://${MEDIA_HOST}/xhs-local/healthz"
if curl -fsS --max-time 12 "${PUBLIC_HEALTH}" >/dev/null; then
  PUBLIC_STATUS="OK"
else
  PUBLIC_STATUS="未从 VPS 自检成功；本地隧道已正常，请检查 TLS/Caddy。"
fi

cat > "${REGISTRY_FILE}" <<EOF
Veyr External MCP Registry · Xiaohongshu local
Name: Xiaohongshu 本机浏览器（优先）
Slug: xiaohongshu_local
Endpoint: https://${MEDIA_HOST}/xhs-local/mcp
Credential header: Authorization
Credential value: Bearer <电脑 C:\\Users\\你的用户名\\.veyr\\xhs-local-token.txt 里的内容>
Enabled: yes
EOF
chmod 600 "${REGISTRY_FILE}"

echo
echo "== Xiaohongshu local bridge ready =="
echo "Tunnel health: OK · 127.0.0.1:${XHS_PORT}"
echo "Public health: ${PUBLIC_STATUS}"
echo "Caddy backup: ${backup}"
echo "Registry card: ${REGISTRY_FILE}"
echo
echo "Veyr → 设置 → External MCP Registry → Xiaohongshu 本机浏览器（优先）："
echo "  Endpoint: https://${MEDIA_HOST}/xhs-local/mcp"
echo "  Credential header: Authorization"
echo "  Credential value: Bearer <电脑本机 xhs-local-token.txt 的内容>"
