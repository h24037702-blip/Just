#!/usr/bin/env bash
set -euo pipefail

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
echo

echo "-- Fail2ban --"
if command -v fail2ban-client >/dev/null 2>&1; then
  fail2ban-client status sshd || fail2ban-client status || true
else
  echo "fail2ban: not installed"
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
for port in 8787 18060 18061; do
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

echo "-- Veyr/Caddy services --"
systemctl is-active caddy 2>/dev/null && echo "caddy: active" || true
systemctl --no-pager --plain --type=service --state=running 2>/dev/null | grep -E 'veyr-|caddy|fail2ban' || true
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
