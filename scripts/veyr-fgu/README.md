# Veyr × Fantasy Grounds MCP Bridge

这两个 Windows 脚本只负责把官方 Fantasy Grounds MCP Bridge 接给 Veyr。

前提：
- Fantasy Grounds Unity 已安装；
- Forge 中安装官方 Fantasy Grounds MCP Bridge；
- 官方 Python MCP Server 已下载并运行作者提供的 Setup.ps1；
- FGU campaign 已启用扩展，并在聊天输入 /fgmcp start。

文件：
- veyr-fgu-local-pc.ps1：把官方 STDIO server.py 包成仅监听 127.0.0.1:18062 的 Streamable HTTP MCP，并生成独立 API Key。
- veyr-fgu-local-tunnel.ps1：通过 reverse SSH 把 VPS 的 127.0.0.1:18062 映射到本机。

Veyr 不依赖官方 Codex listener 才能调用 MCP 工具。listener 的用途主要是处理 FGU 聊天中的 @ai / /ai 自动回复。

当前第一阶段：
- Veyr 可以通过 External MCP Registry 读取 Fantasy Grounds 状态和调用 Bridge 工具；
- 模型路由要求把这个连接视为 Veyr 自己的玩家席位，并尊重 Fantasy Grounds 的写操作权限确认；
- 自动“轮到 Veyr 角色就自行唤醒”需要在真实安装后读取实际 tools/list / event stream，再做第二阶段 Turn Listener，避免猜工具名。

安全：
- 本地 Supergateway 只监听 127.0.0.1；
- 不把 18062 直接开放到公网；
- API Key 放在 ~/.veyr/fantasygrounds-local-token.txt；
- VPS 只接 reverse SSH 回环端口，再由现有 HTTPS 反代暴露。
