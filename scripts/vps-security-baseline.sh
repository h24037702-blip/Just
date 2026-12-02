#!/usr/bin/env bash
set -euo pipefail

# Veyr VPS light security baseline for Debian/Ubuntu.
# Safe defaults: keeps the existing SSH port/auth method and keeps TCP forwarding available.
# Optional:
#   VEYR_ALLOW_WEB=auto           auto-detect Caddy/Nginx/Apache or active 80/443 listeners (default)
#   VEYR_ALLOW_WEB=1              always open 80/443
#   VEYR_ALLOW_WEB=0              keep 80/443 closed
#   VEYR_EXTRA_TCP_PORTS=1234,5678  allow additional TCP ports
#   VEYR_JOURNAL_MAX=200M         journald disk cap

if [[ "$(id -u)" -ne 0 ]]; then
  echo "请用 root 运行：sudo bash scripts/vps-security-baseline.sh"
  exit 1
fi

if ! command -v apt-get >/dev/null 2>&1; then
  echo "当前脚本只自动配置 Debian/Ubuntu；未修改这台机器。"
  exit 2
fi

export DEBIAN_FRONTEND=noninteractive
VEYR_ALLOW_WEB="${VEYR_ALLOW_WEB:-auto}"
VEYR_EXTRA_TCP_PORTS="${VEYR_EXTRA_TCP_PORTS:-}"
VEYR_JOURNAL_MAX="${VEYR_JOURNAL_MAX:-200M}"

detect_ssh_port() {
  local port=""
  if command -v sshd >/dev/null 2>&1; then
    port="$(sshd -T 2>/dev/null | awk '$1=="port"{print $2; exit}' || true)"
  fi
  if [[ -z "$port" && -r /etc/ssh/sshd_config ]]; then
    port="$(awk 'tolower($1)=="port" && $2 ~ /^[0-9]+$/ {print $2; exit}' /etc/ssh/sshd_config || true)"
  fi
  printf '%s' "${port:-22}"
}

detect_web_need() {
  if [[ "$ALLOW_WEB" == "1" ]]; then
    printf '1'
    return
  fi
  if [[ "$VEYR_ALLOW_WEB" == "0" ]]; then
    printf '0'
    return
  fi

  if command -v caddy >/dev/null 2>&1 || command -v nginx >/dev/null 2>&1 || command -v apache2 >/dev/null 2>&1; then
    printf '1'
    return
  fi

  if ss -lnt 2>/dev/null | awk '{print $4}' | grep -Eq '(^|:)(80|443)
apt-get install -y --no-install-recommends   ca-certificates ufw fail2ban unattended-upgrades

# Firewall: add SSH first, then enable deny-by-default.
ufw default deny incoming
ufw default allow outgoing
ufw allow "${SSH_PORT}/tcp" comment 'SSH'
if [[ "$VEYR_ALLOW_WEB" == "1" ]]; then
  ufw allow 80/tcp comment 'HTTP for Caddy ACME/redirect'
  ufw allow 443/tcp comment 'HTTPS for Veyr reverse proxy'
fi

if [[ -n "$VEYR_EXTRA_TCP_PORTS" ]]; then
  IFS=',' read -r -a extra_ports <<< "$VEYR_EXTRA_TCP_PORTS"
  for port in "${extra_ports[@]}"; do
    port="${port//[[:space:]]/}"
    if [[ "$port" =~ ^[0-9]{1,5}$ ]] && (( port >= 1 && port <= 65535 )); then
      ufw allow "${port}/tcp" comment 'Veyr explicit extra port'
    else
      echo "跳过无效额外端口：$port" >&2
    fi
  done
fi

ufw logging low
ufw --force enable

# SSH brute-force protection. Do not change PasswordAuthentication,
# PermitRootLogin, SSH port, or AllowTcpForwarding here: current Veyr
# maintenance and the Xiaohongshu reverse SSH tunnel may rely on them.
install -d -m 0755 /etc/fail2ban/jail.d
cat > /etc/fail2ban/jail.d/veyr-sshd.local <<'EOF'
[sshd]
enabled = true
backend = systemd
maxretry = 6
findtime = 10m
bantime = 1h
bantime.increment = true
bantime.factor = 2
EOF
systemctl enable --now fail2ban
systemctl restart fail2ban

# Debian-supported automatic security updates.
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
systemctl enable --now apt-daily.timer apt-daily-upgrade.timer >/dev/null 2>&1 || true

# Keep logs useful without allowing tiny VPS disks to fill indefinitely.
install -d -m 0755 /etc/systemd/journald.conf.d
cat > /etc/systemd/journald.conf.d/veyr-limits.conf <<EOF
[Journal]
SystemMaxUse=$VEYR_JOURNAL_MAX
RuntimeMaxUse=64M
MaxRetentionSec=7day
Compress=yes
EOF
systemctl restart systemd-journald

echo
echo "== Enabled protection =="
ufw status verbose || true
fail2ban-client status sshd || true
echo
echo "== Listening sockets =="
ss -lntup || true
echo
echo "安全基线完成。SSH 登录方式和端口未被脚本改写；TCP forwarding 也未关闭。"
if [[ "$ALLOW_WEB" == "0" ]]; then
  echo "这台机未检测到 Web 反代，因此没有开放 80/443。以后如果安装 Caddy/Nginx，可用 VEYR_ALLOW_WEB=1 重新运行。"
fi
echo "接着运行 scripts/vps-security-audit.sh 检查是否还有服务直接监听公网。"
; then
    printf '1'
    return
  fi

  printf '0'
}

SSH_PORT="$(detect_ssh_port)"
ALLOW_WEB="$(detect_web_need)"
echo "== Veyr VPS security baseline =="
echo "SSH port: $SSH_PORT"
echo "Open 80/443: $ALLOW_WEB (VEYR_ALLOW_WEB=$VEYR_ALLOW_WEB)"

apt-get update
apt-get install -y --no-install-recommends   ca-certificates ufw fail2ban unattended-upgrades

# Firewall: add SSH first, then enable deny-by-default.
ufw default deny incoming
ufw default allow outgoing
ufw allow "${SSH_PORT}/tcp" comment 'SSH'
if [[ "$VEYR_ALLOW_WEB" == "1" ]]; then
  ufw allow 80/tcp comment 'HTTP for Caddy ACME/redirect'
  ufw allow 443/tcp comment 'HTTPS for Veyr reverse proxy'
fi

if [[ -n "$VEYR_EXTRA_TCP_PORTS" ]]; then
  IFS=',' read -r -a extra_ports <<< "$VEYR_EXTRA_TCP_PORTS"
  for port in "${extra_ports[@]}"; do
    port="${port//[[:space:]]/}"
    if [[ "$port" =~ ^[0-9]{1,5}$ ]] && (( port >= 1 && port <= 65535 )); then
      ufw allow "${port}/tcp" comment 'Veyr explicit extra port'
    else
      echo "跳过无效额外端口：$port" >&2
    fi
  done
fi

ufw logging low
ufw --force enable

# SSH brute-force protection. Do not change PasswordAuthentication,
# PermitRootLogin, SSH port, or AllowTcpForwarding here: current Veyr
# maintenance and the Xiaohongshu reverse SSH tunnel may rely on them.
install -d -m 0755 /etc/fail2ban/jail.d
cat > /etc/fail2ban/jail.d/veyr-sshd.local <<'EOF'
[sshd]
enabled = true
backend = systemd
maxretry = 6
findtime = 10m
bantime = 1h
bantime.increment = true
bantime.factor = 2
EOF
systemctl enable --now fail2ban
systemctl restart fail2ban

# Debian-supported automatic security updates.
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
systemctl enable --now apt-daily.timer apt-daily-upgrade.timer >/dev/null 2>&1 || true

# Keep logs useful without allowing tiny VPS disks to fill indefinitely.
install -d -m 0755 /etc/systemd/journald.conf.d
cat > /etc/systemd/journald.conf.d/veyr-limits.conf <<EOF
[Journal]
SystemMaxUse=$VEYR_JOURNAL_MAX
RuntimeMaxUse=64M
MaxRetentionSec=7day
Compress=yes
EOF
systemctl restart systemd-journald

echo
echo "== Enabled protection =="
ufw status verbose || true
fail2ban-client status sshd || true
echo
echo "== Listening sockets =="
ss -lntup || true
echo
echo "安全基线完成。SSH 登录方式和端口未被脚本改写；TCP forwarding 也未关闭。"
echo "接着运行 scripts/vps-security-audit.sh 检查是否还有服务直接监听公网。"
