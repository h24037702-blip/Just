#!/usr/bin/env bash
set -euo pipefail

STATUS_FILE="${VEYR_PLUGIN_EXECUTOR_STATUS_FILE:-/root/VEYR-PLUGIN-EXECUTOR-STATUS.txt}"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "请用 root 运行。"
  exit 1
fi

if [[ ! -f "${STATUS_FILE}" ]]; then
  echo "❌ 找不到 executor 状态卡：${STATUS_FILE}"
  exit 2
fi

read_status_value() {
  local key="$1"
  sed -n "s|^${key}=||p" "${STATUS_FILE}" | tail -n1 | tr -d '\r\n'
}

EXECUTOR_URL="$(read_status_value 'Supabase secret VEYR_PLUGIN_EXECUTOR_URL')"
EXECUTOR_TOKEN="$(read_status_value 'Supabase secret VEYR_PLUGIN_EXECUTOR_TOKEN')"

if [[ -z "${EXECUTOR_URL}" || "${#EXECUTOR_TOKEN}" -lt 24 ]]; then
  echo "❌ 状态卡里缺少有效 executor URL/token；先重新运行 bootstrap。"
  exit 3
fi

load_release_profile() {
  local file="$1"
  local key value
  while IFS='=' read -r key value || [[ -n "${key:-}" ]]; do
    key="$(printf '%s' "${key:-}" | tr -d '[:space:]')"
    value="${value:-}"
    value="${value%$'\r'}"
    [[ -z "${key}" || "${key}" == \#* ]] && continue
    case "${key}" in
      SUPABASE_PROJECT_REF|SUPABASE_ACCESS_TOKEN)
        if [[ "${value}" == \"*\" && "${value}" == *\" ]]; then
          value="${value:1:${#value}-2}"
        elif [[ "${value}" == \'*\' && "${value}" == *\' ]]; then
          value="${value:1:${#value}-2}"
        fi
        export "${key}=${value}"
        ;;
    esac
  done < "${file}"
}

if [[ -z "${SUPABASE_PROJECT_REF:-}" || -z "${SUPABASE_ACCESS_TOKEN:-}" ]]; then
  PROFILE="$(find /root /opt /srv /home -maxdepth 7 -type f -path '*/.veyr-release/*.local' -print -quit 2>/dev/null || true)"
  if [[ -n "${PROFILE}" ]]; then
    load_release_profile "${PROFILE}"
    echo "Found release profile: ${PROFILE}"
  fi
fi

if [[ -z "${SUPABASE_PROJECT_REF:-}" ]]; then
  REF_FILE="$(find /root /opt /srv /home -maxdepth 8 -type f -path '*/supabase/.temp/project-ref' -print -quit 2>/dev/null || true)"
  if [[ -n "${REF_FILE}" ]]; then
    SUPABASE_PROJECT_REF="$(tr -d '[:space:]' < "${REF_FILE}")"
    export SUPABASE_PROJECT_REF
    echo "Found linked project ref."
  fi
fi

if ! command -v npx >/dev/null 2>&1; then
  echo "Installing npm/npx helper..."
  DEBIAN_FRONTEND=noninteractive apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends npm >/dev/null
fi

if [[ -z "${SUPABASE_PROJECT_REF:-}" ]]; then
  PROJECTS_JSON="$(npx -y supabase@latest projects list --output json 2>/dev/null || true)"
  if [[ -n "${PROJECTS_JSON}" ]]; then
    SUPABASE_PROJECT_REF="$(printf '%s' "${PROJECTS_JSON}" | python3 -c '
import json, sys
try:
    rows=json.load(sys.stdin)
except Exception:
    rows=[]
if isinstance(rows,list) and len(rows)==1:
    row=rows[0]
    print(row.get("id") or row.get("ref") or "")
' | tr -d '[:space:]')"
    export SUPABASE_PROJECT_REF
    if [[ -n "${SUPABASE_PROJECT_REF}" ]]; then
      echo "Found the only authenticated Supabase project."
    fi
  fi
fi

if [[ -z "${SUPABASE_PROJECT_REF:-}" ]]; then
  echo "⚠️ NEED_PROJECT_REF"
  echo "VPS 上没有找到旧 release profile / linked project，而且当前 CLI 不能唯一确定项目。"
  exit 20
fi

TMP_ENV="$(mktemp)"
trap 'rm -f "${TMP_ENV}"' EXIT
chmod 0600 "${TMP_ENV}"
cat > "${TMP_ENV}" <<EOF
VEYR_PLUGIN_EXECUTOR_URL=${EXECUTOR_URL}
VEYR_PLUGIN_EXECUTOR_TOKEN=${EXECUTOR_TOKEN}
EOF

echo "Syncing executor secrets to Supabase project ${SUPABASE_PROJECT_REF}..."
if npx -y supabase@latest secrets set --project-ref "${SUPABASE_PROJECT_REF}" --env-file "${TMP_ENV}"; then
  echo "===== VEYR PLUGIN EXECUTOR SECRET SYNC OK ====="
  echo "URL/token 已写入 Supabase Edge secrets；敏感 token 未输出。"
  exit 0
fi

echo "⚠️ NEED_SUPABASE_LOGIN"
echo "项目已找到，但这台 VPS 没有可用的 Supabase 管理登录。"
echo "executor 本体仍然正常运行；没有回滚任何服务。"
exit 21
