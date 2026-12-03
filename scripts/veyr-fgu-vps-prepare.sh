#!/usr/bin/env bash
set -euo pipefail

CADDYFILE="${CADDYFILE:-/etc/caddy/Caddyfile}"
FG_PORT="${VEYR_FGU_REMOTE_PORT:-18062}"
FG_PATH="${VEYR_FGU_PATH:-/fgu/*}"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "请用 root 运行。"
  exit 1
fi

if ! command -v caddy >/dev/null 2>&1; then
  echo "未找到 caddy；这台 VPS 当前不能自动准备 FG HTTPS 路由。"
  exit 1
fi

if [[ ! -f "${CADDYFILE}" ]]; then
  echo "未找到 ${CADDYFILE}"
  exit 1
fi

backup="${CADDYFILE}.fgu-$(date +%Y%m%d-%H%M%S).bak"
cp "${CADDYFILE}" "${backup}"

if grep -q 'handle_path /fgu/\*' "${CADDYFILE}"; then
  sed -i '/handle_path \/fgu\/\*/,/}/ s#reverse_proxy[[:space:]].*#        reverse_proxy 127.0.0.1:'"${FG_PORT}"'#' "${CADDYFILE}"
else
  sed -i '/encode gzip/a\    handle_path /fgu/* {\n        reverse_proxy 127.0.0.1:'"${FG_PORT}"'\n    }' "${CADDYFILE}"
fi

caddy validate --config "${CADDYFILE}"
systemctl reload caddy

echo
echo "FG VPS 入口已准备："
echo "  HTTPS path: /fgu/mcp"
echo "  VPS loopback target: 127.0.0.1:${FG_PORT}/mcp"
echo "  Caddy backup: ${backup}"
echo
if ss -ltn 2>/dev/null | grep -q "127.0.0.1:${FG_PORT}"; then
  echo "状态：VPS 的 ${FG_PORT} 已有监听。"
else
  echo "状态：等待 Windows 电脑建立 reverse SSH；此时 HTTPS 返回 502 属于预期。"
fi
echo
echo "Veyr External MCP Registry："
echo "  Name: Fantasy Grounds MCP"
echo "  Slug: fantasygrounds"
echo "  Endpoint: https://<当前VPS域名>/fgu/mcp"
echo "  Credential header: X-API-Key"
echo "  Credential value: 等 Windows veyr-fgu-local-pc.ps1 生成后再填"
echo "  现在先保持停用；电脑桥在线后再启用。"
