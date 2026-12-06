#!/usr/bin/env bash
set -euo pipefail

# CrowdSec staged hardening for Veyr VPS hosts.
#
# Default is observation-only:
#   sudo bash scripts/vps-crowdsec-stage.sh
#
# Explicit enforcement requires BOTH variables:
#   VEYR_CROWDSEC_MODE=enforce VEYR_CROWDSEC_CONFIRM_ENFORCE=YES \
#     sudo -E bash scripts/vps-crowdsec-stage.sh
#
# The script deliberately does NOT change:
# - SSH port
# - PasswordAuthentication / PermitRootLogin
# - AllowTcpForwarding / reverse SSH tunnels
# - the existing UFW or hand-written nftables rules
# - Fail2ban (it remains available as the existing local blocker)

if [[ "$(id -u)" -ne 0 ]]; then
  echo "请用 root 运行：sudo bash scripts/vps-crowdsec-stage.sh"
  exit 1
fi

if ! command -v apt-get >/dev/null 2>&1; then
  echo "当前脚本只自动处理 Debian/Ubuntu；没有修改这台机器。"
  exit 2
fi

MODE="${VEYR_CROWDSEC_MODE:-observe}"
CONFIRM="${VEYR_CROWDSEC_CONFIRM_ENFORCE:-NO}"

case "$MODE" in
  observe|enforce) ;;
  *)
    echo "VEYR_CROWDSEC_MODE 只接受 observe / enforce；当前值：$MODE" >&2
    exit 3
    ;;
esac

export DEBIAN_FRONTEND=noninteractive

apt-get update
apt-get install -y --no-install-recommends ca-certificates curl gnupg apt-transport-https

if [[ ! -f /etc/apt/keyrings/crowdsec_crowdsec-archive-keyring.gpg ]]; then
  install -d -m 0755 /etc/apt/keyrings
  tmp_key="$(mktemp)"
  trap 'rm -f "$tmp_key"' EXIT
  curl -fsSL https://packagecloud.io/crowdsec/crowdsec/gpgkey -o "$tmp_key"
  gpg --dearmor --yes -o /etc/apt/keyrings/crowdsec_crowdsec-archive-keyring.gpg "$tmp_key"
  chmod 0644 /etc/apt/keyrings/crowdsec_crowdsec-archive-keyring.gpg
fi

cat > /etc/apt/sources.list.d/crowdsec_crowdsec.list <<'EOF'
deb [signed-by=/etc/apt/keyrings/crowdsec_crowdsec-archive-keyring.gpg] https://packagecloud.io/crowdsec/crowdsec/any any main
EOF

apt-get update
candidate="$(apt-cache policy crowdsec | awk '/Candidate:/{print $2; exit}')"
echo "CrowdSec candidate: ${candidate:-unknown}"
apt-get install -y --no-install-recommends crowdsec

# Keep SSH detection explicit even if service discovery already installed it.
cscli collections install crowdsecurity/sshd >/dev/null 2>&1 || true
systemctl enable --now crowdsec
systemctl reload crowdsec 2>/dev/null || systemctl restart crowdsec

echo
echo "== CrowdSec observation =="
systemctl --no-pager --full status crowdsec 2>/dev/null | sed -n '1,25p' || true
cscli collections inspect crowdsecurity/sshd 2>/dev/null | sed -n '1,80p' || true
cscli metrics show acquisition 2>/dev/null | sed -n '1,120p' || true
cscli decisions list 2>/dev/null | sed -n '1,80p' || true

if [[ "$MODE" == "observe" ]]; then
  echo
  echo "CrowdSec 已进入观察阶段；现有 Fail2ban 继续负责本机 SSH 封禁。"
  echo "这一步不会安装 firewall bouncer，也不会改现有 UFW/nftables 规则。"
  echo "先运行 scripts/vps-security-audit.sh 确认 acquisition 正在读 SSH 日志，再考虑 enforce。"
  exit 0
fi

if [[ "$CONFIRM" != "YES" ]]; then
  echo
  echo "enforce 模式需要 VEYR_CROWDSEC_CONFIRM_ENFORCE=YES；当前没有开启封禁。"
  exit 4
fi

if command -v nft >/dev/null 2>&1; then
  apt-get install -y --no-install-recommends crowdsec-firewall-bouncer-nftables
  BOUNCER_MODE="nftables"
else
  apt-get install -y --no-install-recommends crowdsec-firewall-bouncer-iptables
  BOUNCER_MODE="iptables"
fi

systemctl enable --now crowdsec-firewall-bouncer

echo
echo "== CrowdSec enforcement enabled =="
echo "Firewall bouncer mode: $BOUNCER_MODE"
systemctl --no-pager --full status crowdsec-firewall-bouncer 2>/dev/null | sed -n '1,30p' || true
cscli bouncers list 2>/dev/null || true
cscli decisions list 2>/dev/null | sed -n '1,80p' || true

echo
echo "现有 SSH 登录方式、端口、TCP forwarding 和 Fail2ban 均未被脚本改写。"
echo "若本机另有会 flush 整个 nftables ruleset 的自定义服务，重载该服务后应重新检查 CrowdSec bouncer 状态。"
