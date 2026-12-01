#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="${VEYR_MEDIA_DIR:-/opt/veyr-media}"
BILI_DIR="${ROOT_DIR}/bilibili-agent-mcp"
XHS_DIR="${ROOT_DIR}/xiaohongshu"
BILI_REPO="https://github.com/Gsxcheng/Bilibili-Agent-mcp.git"
XHS_REPO="xpzouying/xiaohongshu-mcp"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "请用 root 运行：sudo bash scripts/veyr-media-vps-bootstrap.sh"
  exit 1
fi

echo "== Veyr Media Companion / 2GB-light bootstrap =="
free -h || true

apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
  ca-certificates curl git jq nodejs npm
mkdir -p "${ROOT_DIR}" "${XHS_DIR}"

if [[ -d "${BILI_DIR}/.git" ]]; then
  git -C "${BILI_DIR}" pull --ff-only
else
  git clone --depth=1 "${BILI_REPO}" "${BILI_DIR}"
fi
cd "${BILI_DIR}"
npm install

if [[ ! -f .env ]]; then
  cat > .env <<'EOF'
BILIBILI_ALLOW_WRITE=false
BILIBILI_MCP_HOST=127.0.0.1
BILIBILI_MCP_PORT=8787
EOF
fi

cat > /etc/systemd/system/veyr-bilibili-mcp.service <<EOF
[Unit]
Description=Veyr read-only Bilibili MCP
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${BILI_DIR}
Environment=BILIBILI_ALLOW_WRITE=false
ExecStart=/usr/bin/npm run start:http
Restart=on-failure
RestartSec=5
MemoryMax=480M

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now veyr-bilibili-mcp.service

release_json="$(curl -fsSL "https://api.github.com/repos/${XHS_REPO}/releases/latest")"
mcp_url="$(printf '%s' "${release_json}" | jq -r '.assets[] | select(.name=="xiaohongshu-mcp-linux-amd64") | .browser_download_url' | head -n1)"
login_url="$(printf '%s' "${release_json}" | jq -r '.assets[] | select(.name=="xiaohongshu-login-linux-amd64") | .browser_download_url' | head -n1)"

if [[ -n "${mcp_url}" && "${mcp_url}" != "null" ]]; then
  curl -fL "${mcp_url}" -o "${XHS_DIR}/xiaohongshu-mcp"
  chmod +x "${XHS_DIR}/xiaohongshu-mcp"
fi
if [[ -n "${login_url}" && "${login_url}" != "null" ]]; then
  curl -fL "${login_url}" -o "${XHS_DIR}/xiaohongshu-login"
  chmod +x "${XHS_DIR}/xiaohongshu-login"
fi

cat > "${XHS_DIR}/START-XHS-ON-DEMAND.txt" <<'EOF'
Veyr intentionally does not keep Xiaohongshu Chromium resident on a 2GB VPS.

First login:
  cd /opt/veyr-media/xiaohongshu
  ./xiaohongshu-login

When Veyr needs Xiaohongshu:
  ./xiaohongshu-mcp

MCP listens on port 18060. Put /mcp behind your existing HTTPS reverse proxy/access control.
Do not expose bare :18060 to the public Internet.
EOF

echo
echo "Bilibili MCP: systemctl status veyr-bilibili-mcp"
echo "Xiaohongshu binaries: ${XHS_DIR}"
echo "Xiaohongshu is intentionally ON-DEMAND on 2GB RAM."
echo "No ffmpeg was installed."
free -h || true
