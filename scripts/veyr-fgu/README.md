# Veyr × Fantasy Grounds MCP Bridge

当前主路线已经从 reverse SSH 改为现有 Cloudflare Worker 的固定 Relay。

## 架构

Fantasy Grounds → 本机 MCP 127.0.0.1:18062 → Windows 主动 WSS 443 → just.h24037702.workers.dev → Veyr External MCP Registry

不再要求 VPS reverse SSH，不开放公网 18062，不需要额外香港/日本中继 VPS，也不需要自有 Cloudflare DNS 域名。

## 文件

- veyr-fgu-local-pc.ps1：官方 Bridge 路线，把 STDIO server.py 包成只监听 127.0.0.1:18062 的 Streamable HTTP MCP，并生成独立 API Key。
- veyr-fgu-kraken-local-pc.ps1：Kraken Agent Bridge 路线。
- veyr-fgu-local-tunnel.ps1：文件名为兼容旧习惯保留；内部已经是 Cloudflare WebSocket Relay，不再调用 ssh。
- cloudflare/fgu-relay.js：Durable Object，协调 Windows Relay 与 Veyr 发来的 MCP HTTP 请求。
- cloudflare/frontend-worker.js：固定 /api/fgu-relay/* 入口。

## 凭据

本机 token 保存在 ~/.veyr/fantasygrounds-local-token.txt。
同一个随机 256-bit X-API-Key 同时用于本机 Supergateway、Windows 到 Cloudflare Relay 的 WebSocket 身份、Veyr External MCP Registry。
Worker 不把 token 写进 URL，只用 SHA-256 结果选择隔离的 Durable Object 房间，原始 X-API-Key 继续透传给本机 MCP 做第二次校验。

## 使用

运行官方或 Kraken 本机脚本时，Cloudflare Relay 会自动在后台启动。
External MCP Registry 的 Endpoint 固定为 https://just.h24037702.workers.dev/api/fgu-relay/mcp。
Credential Header 使用 X-API-Key，Credential Value 使用本机 token 文件内容。
网络闪断后 Relay 每 3 秒自动重连。SSH 可以完全离线，FG Relay 仍是独立通道。

Veyr 不依赖官方 Codex listener 才能调用 MCP 工具。listener 主要用于 FGU 聊天中的 @ai / /ai 自动回复。

当前第一阶段：
- Veyr 可以通过 External MCP Registry 读取 Fantasy Grounds 状态和调用 Bridge 工具；
- 模型路由把连接视为 Veyr 自己的玩家席位，并尊重 Fantasy Grounds 的写操作权限确认；
- 自动“轮到 Veyr 角色就自行唤醒”仍需真实安装后读取实际 tools/list / event stream，再做第二阶段 Turn Listener。
