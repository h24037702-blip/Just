#!/usr/bin/env bash
set -euo pipefail

cat <<'TXT'
Fantasy Grounds 的 VPS reverse SSH / Caddy 路线已经退役。

当前固定入口：
  https://just.h24037702.workers.dev/api/fgu-relay/mcp

Windows 本机：
  127.0.0.1:18062/mcp
  -> veyr-fgu-local-tunnel.ps1（现为 Cloudflare WSS Relay）
  -> just.h24037702.workers.dev

这个兼容脚本不会修改 Caddy、不会开放 18062，也不会建立 reverse SSH。
请在 Veyr External MCP Registry 使用：
  Name: Fantasy Grounds MCP
  Slug: fantasygrounds
  Endpoint: https://just.h24037702.workers.dev/api/fgu-relay/mcp
  Credential header: X-API-Key
  Credential value: ~/.veyr/fantasygrounds-local-token.txt
TXT
