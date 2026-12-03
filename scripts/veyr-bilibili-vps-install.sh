#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="${VEYR_MEDIA_DIR:-/opt/veyr-media}"
SERVICE_USER="${VEYR_MEDIA_USER:-veyr-media}"
BILI_DIR="${ROOT_DIR}/bilibili-agent-mcp"
DOWNLOAD_DIR="${ROOT_DIR}/downloads"
BILI_REPO="https://github.com/Gsxcheng/Bilibili-Agent-mcp.git"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "请用 root 运行：sudo bash scripts/veyr-bilibili-vps-install.sh"
  exit 1
fi

echo "== Veyr · Bilibili read-only MCP installer =="

apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
  ca-certificates curl git nodejs npm

if ! id "${SERVICE_USER}" >/dev/null 2>&1; then
  useradd --system --user-group --home-dir "${ROOT_DIR}" --create-home --shell /usr/sbin/nologin "${SERVICE_USER}"
fi

mkdir -p "${ROOT_DIR}" "${DOWNLOAD_DIR}"
chown -R "${SERVICE_USER}:${SERVICE_USER}" "${ROOT_DIR}"

if [[ -d "${BILI_DIR}/.git" ]]; then
  runuser -u "${SERVICE_USER}" -- env HOME="${ROOT_DIR}" git -C "${BILI_DIR}" pull --ff-only
else
  runuser -u "${SERVICE_USER}" -- env HOME="${ROOT_DIR}" git clone --depth=1 "${BILI_REPO}" "${BILI_DIR}"
fi

runuser -u "${SERVICE_USER}" -- env HOME="${ROOT_DIR}" bash -c "cd '${BILI_DIR}' && npm install"

cat > "${BILI_DIR}/.env" <<EOF
BILIBILI_ALLOW_WRITE=false
BILIBILI_MCP_HOST=127.0.0.1
BILIBILI_MCP_PORT=8787
BILIBILI_DOWNLOAD_DIR=${DOWNLOAD_DIR}
EOF
chown "${SERVICE_USER}:${SERVICE_USER}" "${BILI_DIR}/.env"
chmod 600 "${BILI_DIR}/.env"

cat > /etc/systemd/system/veyr-bilibili-mcp.service <<EOF
[Unit]
Description=Veyr read-only Bilibili MCP
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${SERVICE_USER}
Group=${SERVICE_USER}
WorkingDirectory=${BILI_DIR}
Environment=HOME=${ROOT_DIR}
Environment=BILIBILI_ALLOW_WRITE=false
Environment=BILIBILI_MCP_HOST=127.0.0.1
Environment=BILIBILI_MCP_PORT=8787
Environment=BILIBILI_DOWNLOAD_DIR=${DOWNLOAD_DIR}
ExecStart=/usr/bin/npm run start:http
Restart=on-failure
RestartSec=5
UMask=0077
MemoryMax=480M
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictSUIDSGID=true
CapabilityBoundingSet=
AmbientCapabilities=
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now veyr-bilibili-mcp.service
sleep 2

echo
systemctl --no-pager --full status veyr-bilibili-mcp.service || true
echo
echo "Loopback endpoint: http://127.0.0.1:8787"
echo "Write tools: disabled"
echo "Service user: ${SERVICE_USER}"
echo

TOKEN_FILE="${ROOT_DIR}/.bilibili-agent-mcp/token"
if [[ -f "${TOKEN_FILE}" ]]; then
  echo "MCP token file: ${TOKEN_FILE}"
  echo "请不要把 token 发到聊天或提交到 Git。"
else
  echo "token 文件尚未出现；查看日志：journalctl -u veyr-bilibili-mcp -n 80 --no-pager"
fi

echo
echo "下一步：只把 127.0.0.1:8787 通过你现有的 VPS HTTPS/Caddy 路由暴露；不要直接开放 8787 公网端口。"
