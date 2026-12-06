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

# Debian/Ubuntu often sends OpenSSH logs to journald. Service discovery may leave
# acquisition empty on a freshly installed host, so keep one explicit Veyr-owned
# datasource instead of editing CrowdSec-generated setup files.
install -d -m 0755 /etc/crowdsec/acquis.d
SSH_UNIT=""
if systemctl list-unit-files 2>/dev/null | grep -q '^ssh\.service'; then
  SSH_UNIT="ssh.service"
elif systemctl list-unit-files 2>/dev/null | grep -q '^sshd\.service'; then
  SSH_UNIT="sshd.service"
fi

if [[ -n "$SSH_UNIT" ]]; then
  cat > /etc/crowdsec/acquis.d/veyr-ssh-journal.yaml <<EOF
source: journalctl
journalctl_filter:
  - "_SYSTEMD_UNIT=$SSH_UNIT"
labels:
  type: syslog
EOF
  rm -f /etc/crowdsec/acquis.d/veyr-ssh-comm.yaml /etc/crowdsec/acquis.d/veyr-ssh-file.yaml
  echo "CrowdSec SSH acquisition: journald / $SSH_UNIT"
elif command -v journalctl >/dev/null 2>&1; then
  # Debian 13 / OpenSSH 10 may socket-activate sshd and split per-connection
  # handling into sshd-session. Keep two explicit journal acquisitions so we
  # capture both listener/auth lines and session/login lines.
  cat > /etc/crowdsec/acquis.d/veyr-ssh-comm.yaml <<'EOF'
---
source: journalctl
journalctl_filter:
  - "_COMM=sshd"
labels:
  type: syslog
---
source: journalctl
journalctl_filter:
  - "_COMM=sshd-session"
labels:
  type: syslog
EOF
  rm -f /etc/crowdsec/acquis.d/veyr-ssh-journal.yaml /etc/crowdsec/acquis.d/veyr-ssh-file.yaml
  echo "CrowdSec SSH acquisition: journald / _COMM=sshd + _COMM=sshd-session fallback"
elif [[ -f /var/log/auth.log ]]; then
  cat > /etc/crowdsec/acquis.d/veyr-ssh-file.yaml <<'EOF'
filenames:
  - /var/log/auth.log
labels:
  type: syslog
EOF
  rm -f /etc/crowdsec/acquis.d/veyr-ssh-journal.yaml /etc/crowdsec/acquis.d/veyr-ssh-comm.yaml
  echo "CrowdSec SSH acquisition: /var/log/auth.log"
else
  echo "WARNING: 未检测到可用 SSH 日志源；CrowdSec SSH acquisition 保持未配置。" >&2
fi

systemctl enable --now crowdsec
systemctl restart crowdsec
sleep 2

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
  echo "先确认下面的 acquisition 表出现 journalctl 或 /var/log/auth.log，并且后续有 Lines read，再考虑 enforce。"
  echo "检查命令：cscli metrics show acquisition"
  echo "若刚重启后 Lines read 还是 0，下一次 SSH 登录/失败尝试后再看一次即可。"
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
