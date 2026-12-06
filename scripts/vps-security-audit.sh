#!/usr/bin/env bash
set -euo pipefail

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

SSH_PORT="$(detect_ssh_port)"

echo "== Veyr VPS security audit =="
echo "Time: $(date -Is 2>/dev/null || date)"
echo

if [[ -r /etc/os-release ]]; then
  . /etc/os-release
  echo "OS: ${PRETTY_NAME:-unknown}"
fi
echo "Kernel: $(uname -r)"
echo "Uptime: $(uptime -p 2>/dev/null || true)"
echo

echo "-- Firewall --"
if command -v ufw >/dev/null 2>&1; then
  ufw status verbose || true
else
  echo "UFW: not installed"
fi
if command -v nft >/dev/null 2>&1; then
  echo "nftables: installed"
  systemctl is-enabled nftables 2>/dev/null || true
  systemctl is-active nftables 2>/dev/null || true
  nft list tables 2>/dev/null || true
else
  echo "nftables: not installed"
fi
echo

echo "-- Fail2ban --"
if command -v fail2ban-client >/dev/null 2>&1; then
  fail2ban-client status sshd || fail2ban-client status || true
else
  echo "fail2ban: not installed"
fi
echo

echo "-- CrowdSec --"
if command -v cscli >/dev/null 2>&1; then
  systemctl is-enabled crowdsec 2>/dev/null || true
  systemctl is-active crowdsec 2>/dev/null || true
  cscli collections inspect crowdsecurity/sshd 2>/dev/null | sed -n '1,80p' || true
  cscli metrics show acquisition 2>/dev/null | sed -n '1,120p' || true
  cscli decisions list 2>/dev/null | sed -n '1,80p' || true
else
  echo "crowdsec: not installed"
fi
if systemctl list-unit-files 2>/dev/null | grep -q '^crowdsec-firewall-bouncer'; then
  systemctl is-enabled crowdsec-firewall-bouncer 2>/dev/null || true
  systemctl is-active crowdsec-firewall-bouncer 2>/dev/null || true
else
  echo "crowdsec firewall bouncer: not installed (observation-only is safe until enforcement is explicitly enabled)"
fi
echo

echo "-- Security updates --"
systemctl is-enabled apt-daily-upgrade.timer 2>/dev/null || true
systemctl is-active apt-daily-upgrade.timer 2>/dev/null || true
if command -v apt >/dev/null 2>&1; then
  pending="$(apt list --upgradable 2>/dev/null | sed '1d' | wc -l | tr -d ' ')"
  echo "Pending package upgrades: $pending"
fi
echo

echo "-- Public/listening TCP sockets --"
ss -lntp 2>/dev/null || ss -lnt 2>/dev/null || true
echo

echo "-- Veyr ports that should normally stay loopback-only --"
for port in 8000 8787 8788 9879 18060 18061 18062; do
  lines="$(ss -lnt 2>/dev/null | awk -v p=":$port" '$4 ~ p"$" {print}' || true)"
  if [[ -n "$lines" ]]; then
    echo "Port $port:"
    echo "$lines"
    if echo "$lines" | grep -Eq '(^|[[:space:]])(0\.0\.0\.0|\[::\]|\*):'; then
      echo "WARNING: $port appears publicly bound. Prefer 127.0.0.1/$port behind Caddy."
    fi
  fi
done
echo

echo "-- Unexpected public TCP listeners --"
while IFS= read -r line; do
  [[ -z "$line" ]] && continue
  local_addr="$(awk '{print $4}' <<< "$line")"
  port="${local_addr##*:}"
  port="${port//\]/}"
  if [[ ! "$port" =~ ^[0-9]+$ ]]; then
    continue
  fi
  if [[ "$local_addr" =~ ^0\.0\.0\.0: || "$local_addr" =~ ^\[::\]: || "$local_addr" =~ ^\*: ]]; then
    if [[ "$port" != "$SSH_PORT" && "$port" != "80" && "$port" != "443" ]]; then
      echo "WARNING: public TCP port $port -> $line"
    fi
  fi
done < <(ss -lntH 2>/dev/null || true)
echo

echo "-- Veyr/Caddy services --"
systemctl is-active caddy 2>/dev/null && echo "caddy: active" || true
systemctl --no-pager --plain --type=service --state=running 2>/dev/null | grep -E 'veyr-|caddy|fail2ban|crowdsec' || true
echo

if command -v docker >/dev/null 2>&1; then
  echo "-- Docker published ports --"
  docker ps --format 'table {{.Names}}\t{{.Ports}}' || true
  echo "NOTE: Docker-published ports need separate review because container NAT can bypass ordinary UFW expectations."
  echo
fi

echo "-- Disk / journal --"
df -h / || true
journalctl --disk-usage 2>/dev/null || true
echo
echo "Audit complete."
