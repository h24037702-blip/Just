#!/usr/bin/env bash
set -euo pipefail

CADDYFILE="${CADDYFILE:-/etc/caddy/Caddyfile}"
WSTUNNEL_VERSION="${VEYR_WSTUNNEL_VERSION:-11.1.0}"
WSTUNNEL_PORT="${VEYR_WSTUNNEL_PORT:-18080}"
WSTUNNEL_BIN="/usr/local/bin/wstunnel"
SERVICE_FILE="/etc/systemd/system/veyr-wstunnel.service"
PUBKEY_FILE="/root/.ssh/authorized_keys"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "请用 root 运行。"
  exit 1
fi

if [[ ! -f "${PUBKEY_FILE}" ]]; then
  echo "找不到 ${PUBKEY_FILE}" >&2
  exit 2
fi

PUBKEY="$(grep 'veyr-pc-auto-reconnect' "${PUBKEY_FILE}" | tail -n 1 || true)"
if [[ -z "${PUBKEY}" ]]; then
  echo "authorized_keys 里没有找到 veyr-pc-auto-reconnect 公钥。" >&2
  exit 3
fi

HASH="$(printf '%s' "${PUBKEY}" | sha256sum | awk '{print $1}' | cut -c1-32)"
PATH_PREFIX="veyr-bridge-${HASH}"

case "$(uname -m)" in
  x86_64|amd64)
    ASSET="wstunnel_${WSTUNNEL_VERSION}_linux_amd64.tar.gz"
    EXPECTED_SHA="512edf4e7bb64fc133522220123514868fae75b5bae4124b53e396787276aa23"
    ;;
  aarch64|arm64)
    ASSET="wstunnel_${WSTUNNEL_VERSION}_linux_arm64.tar.gz"
    EXPECTED_SHA="148895f957a68be39e2b65d28c5f2065b9c58c4a0cfd48c560b2b3267f398464"
    ;;
  *)
    echo "当前 CPU 架构暂未自动支持：$(uname -m)" >&2
    exit 4
    ;;
esac

if [[ ! -x "${WSTUNNEL_BIN}" ]] || ! "${WSTUNNEL_BIN}" --version 2>/dev/null | grep -q "${WSTUNNEL_VERSION}"; then
  tmp="$(mktemp -d)"
  trap 'rm -rf "${tmp}"' EXIT
  url="https://github.com/erebe/wstunnel/releases/download/v${WSTUNNEL_VERSION}/${ASSET}"
  echo "下载 wstunnel v${WSTUNNEL_VERSION}..."
  curl -fL --retry 4 --connect-timeout 15 "${url}" -o "${tmp}/wstunnel.tar.gz"
  printf '%s  %s\n' "${EXPECTED_SHA}" "${tmp}/wstunnel.tar.gz" | sha256sum -c -
  tar -xzf "${tmp}/wstunnel.tar.gz" -C "${tmp}"
  found="$(find "${tmp}" -type f -name wstunnel | head -n 1)"
  install -m 0755 "${found}" "${WSTUNNEL_BIN}"
fi

cat > "${SERVICE_FILE}" <<EOF
[Unit]
Description=Veyr WSS transport for PC SSH
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=${WSTUNNEL_BIN} server --restrict-to 127.0.0.1:22 --restrict-http-upgrade-path-prefix ${PATH_PREFIX} --websocket-ping-frequency 15s ws://127.0.0.1:${WSTUNNEL_PORT}
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now veyr-wstunnel.service
sleep 2
systemctl is-active --quiet veyr-wstunnel.service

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

if [[ -z "${MEDIA_HOST}" ]]; then
  echo "没能识别 Caddy HTTPS 域名。" >&2
  exit 5
fi

backup="${CADDYFILE}.wss-ssh-$(date +%Y%m%d-%H%M%S).bak"
cp "${CADDYFILE}" "${backup}"

MATCH_PATH="/${PATH_PREFIX}*"
if grep -qF "reverse_proxy ${MATCH_PATH}" "${CADDYFILE}"; then
  :
else
  sed -i "${SITE_LINE}a\\
    reverse_proxy ${MATCH_PATH} 127.0.0.1:${WSTUNNEL_PORT}" "${CADDYFILE}"
fi

if ! caddy validate --config "${CADDYFILE}"; then
  cp "${backup}" "${CADDYFILE}"
  echo "Caddy 校验失败，已恢复备份。" >&2
  exit 6
fi

systemctl reload caddy

cat > /root/VEYR-WSS-SSH-STATUS.txt <<EOF
Veyr WSS SSH transport
Host: ${MEDIA_HOST}
HTTPS port: 443
Path prefix is derived from the PC public key automatically.
Backend: 127.0.0.1:${WSTUNNEL_PORT}
SSH target: 127.0.0.1:22
Service: veyr-wstunnel.service
EOF
chmod 600 /root/VEYR-WSS-SSH-STATUS.txt

echo
echo "===== VEYR WSS SSH READY ====="
echo "Host: ${MEDIA_HOST}:443"
echo "wstunnel: active"
echo "Caddy: validated + reloaded"
echo "原 SSH 22/2222 没有删除。"
