#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SOURCE_DIR="${SCRIPT_DIR}/veyr-chat-worker"
INSTALL_DIR="${VEYR_CHAT_WORKER_DIR:-/opt/veyr/chat-worker}"
STATE_DIR="${VEYR_CHAT_WORKER_STATE_DIR:-/var/lib/veyr-chat-worker}"
ENV_DIR="/etc/veyr"
ENV_FILE="${ENV_DIR}/chat-worker.env"
SERVICE_FILE="/etc/systemd/system/veyr-chat-worker.service"
SERVICE_USER="${VEYR_CHAT_WORKER_USER:-veyr}"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "请用 root 运行：sudo bash scripts/veyr-chat-worker-install.sh"
  exit 1
fi

if [[ ! -f "${SOURCE_DIR}/worker.py" || ! -f "${SOURCE_DIR}/veyr-chat-worker.service" ]]; then
  echo "缺少 detached chat worker 源文件；请先更新 Veyr 仓库。"
  exit 2
fi

echo "== Veyr detached chat worker installer =="

DEBIAN_FRONTEND=noninteractive apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
  ca-certificates python3 >/dev/null

if ! id "${SERVICE_USER}" >/dev/null 2>&1; then
  useradd --system --home-dir "${STATE_DIR}" --create-home --shell /usr/sbin/nologin "${SERVICE_USER}"
fi

install -d -m 0755 -o root -g root "${INSTALL_DIR}" "${ENV_DIR}"
install -d -m 0750 -o "${SERVICE_USER}" -g "${SERVICE_USER}" "${STATE_DIR}"
install -m 0755 -o root -g root "${SOURCE_DIR}/worker.py" "${INSTALL_DIR}/worker.py"
install -m 0644 -o root -g root "${SOURCE_DIR}/veyr-chat-worker.service" "${SERVICE_FILE}"

if [[ ! -f "${ENV_FILE}" ]]; then
  default_url=""
  for candidate in \
    "${SCRIPT_DIR}/../.env" \
    "${SCRIPT_DIR}/../.env.production" \
    "/opt/veyr/.env" \
    "/opt/veyr/.env.production"
  do
    if [[ -f "${candidate}" ]]; then
      value="$(grep -E '^VITE_SUPABASE_URL=' "${candidate}" | tail -n1 | cut -d= -f2- | tr -d '"'\''[:space:]' || true)"
      if [[ -n "${value}" ]]; then
        default_url="${value}"
        break
      fi
    fi
  done

  echo
  echo "首次安装需要把 VPS worker 连接到当前 Supabase。"
  if [[ -n "${default_url}" ]]; then
    read -r -p "Supabase URL [${default_url}]: " supabase_url
    supabase_url="${supabase_url:-${default_url}}"
  else
    read -r -p "Supabase URL: " supabase_url
  fi
  if [[ -z "${supabase_url}" ]]; then
    echo "Supabase URL 不能为空。"
    exit 3
  fi
  read -r -s -p "Supabase service-role key（输入不回显）: " service_key
  echo
  if [[ -z "${service_key}" ]]; then
    echo "service-role key 不能为空。"
    exit 4
  fi

  umask 077
  cat > "${ENV_FILE}" <<EOF
VEYR_SUPABASE_URL=${supabase_url%/}
VEYR_SUPABASE_SERVICE_ROLE_KEY=${service_key}
VEYR_CHAT_WORKER_ID=vps2-chat-1
VEYR_CHAT_WORKER_POLL_SECONDS=1.5
VEYR_CHAT_WORKER_HTTP_TIMEOUT=145
VEYR_CHAT_WORKER_LEASE_SECONDS=240
EOF
  unset service_key
  chmod 0600 "${ENV_FILE}"
else
  chmod 0600 "${ENV_FILE}"
  echo "复用已有 ${ENV_FILE}"
fi

python3 -m py_compile "${INSTALL_DIR}/worker.py"

systemctl daemon-reload
systemctl enable --now veyr-chat-worker.service
sleep 2

if ! systemctl is-active --quiet veyr-chat-worker.service; then
  echo "worker 启动失败："
  journalctl -u veyr-chat-worker.service -n 80 --no-pager || true
  exit 5
fi

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

worker_ready=""
for attempt in 1 2 3 4 5; do
  worker_ready="$(python3 - <<'PY'
import json
import os
import urllib.request

url = os.environ["VEYR_SUPABASE_URL"].rstrip("/") + "/rest/v1/rpc/veyr_chat_worker_available"
key = os.environ["VEYR_SUPABASE_SERVICE_ROLE_KEY"]
request = urllib.request.Request(
    url,
    data=b"{}",
    method="POST",
    headers={
        "Authorization": "Bearer " + key,
        "apikey": key,
        "Content-Type": "application/json",
    },
)
try:
    with urllib.request.urlopen(request, timeout=10) as response:
        print(str(json.loads(response.read().decode("utf-8"))).lower())
except Exception:
    print("false")
PY
)"
  if [[ "${worker_ready}" == "true" ]]; then
    break
  fi
  sleep 2
done

unset VEYR_SUPABASE_SERVICE_ROLE_KEY

if [[ "${worker_ready}" != "true" ]]; then
  echo "worker 进程已启动，但 Supabase 尚未看到有效 heartbeat。最近日志："
  journalctl -u veyr-chat-worker.service -n 80 --no-pager || true
  exit 6
fi

echo
echo "Veyr detached chat worker 已启动，Supabase heartbeat 正常。"
systemctl --no-pager --full status veyr-chat-worker.service | sed -n '1,12p'
echo
echo "以后更新仓库后重复执行这一条即可："
echo "  sudo bash scripts/veyr-chat-worker-install.sh"
