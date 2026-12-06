# Veyr MCP / VPS 安全基线

更新时间：2026-12-06

## 目标

这套安全层服务于 Veyr 的 MCP 架构，不把现有可用入口一起锁死。

长期不变的约束：

- SSH 密码登录保持可用；
- 不擅自关闭 root 登录；
- 不擅自修改 SSH 端口；
- 不关闭 TCP forwarding；
- Windows 本机 MCP 继续只监听 `127.0.0.1`；
- Fantasy Grounds 不再使用 VPS reverse SSH；它通过 Windows 主动建立到 `just.h24037702.workers.dev` 的 WSS 443 Relay；
- Fantasy Grounds 的公网入口固定为 `https://just.h24037702.workers.dev/api/fgu-relay/mcp`，使用独立 `X-API-Key`；
- 其他 VPS MCP 的公网入口仍由现有 Caddy / HTTPS + 独立凭据承接；
- MCP token 不写进仓库。

## Mintyx 核查结论

Mintyx 是 Xray / VLESS / Hysteria2 / NaiveProxy 的自托管面板，主要价值是线路管理，不是 Veyr MCP 的安全组件。

它能够识别并操作 UFW / firewalld；遇到管理员自写的 nftables 规则时会保持不动，只提示管理员自行放行端口。

Veyr 当前 VPS 已经有自定义 nftables / UFW、Caddy、loopback MCP 和 reverse SSH 边界，因此不把 Mintyx 加进安全基线。只有未来明确需要管理 Xray 代理线路时，再单独评估它；不要为了“加固”而安装。

## CrowdSec 核查结论

CrowdSec 与 Fail2ban 的角色不同：

- Fail2ban 继续提供当前已经验证过的本机 SSH 暴力破解封禁；
- CrowdSec 的 Security Engine 用于读取日志、识别 SSH brute-force / slow brute-force 等行为，并能结合 CrowdSec 社区情报；
- 真正的网络封禁需要额外 Remediation Component / firewall bouncer。

Veyr 采用分阶段上线，避免手机网络或共享出口被误封后失去 SSH：

### 阶段 1：观察

默认只安装 CrowdSec Security Engine + `crowdsecurity/sshd` collection。

```bash
sudo bash scripts/vps-crowdsec-stage.sh
sudo bash scripts/vps-security-audit.sh
```

这个阶段：

- 不安装 firewall bouncer；
- 不改现有 nftables / UFW；
- 不停 Fail2ban；
- 不改 SSH 登录方式。

重点看：

```bash
sudo cscli metrics show acquisition
sudo cscli decisions list
```

确认 SSH acquisition 正常读取以后，再考虑阶段 2。

### 阶段 2：封禁

只有明确准备开启 CrowdSec 防火墙封禁时：

```bash
sudo -E env VEYR_CROWDSEC_MODE=enforce VEYR_CROWDSEC_CONFIRM_ENFORCE=YES \
  bash scripts/vps-crowdsec-stage.sh
```

有 nftables 时安装 nftables firewall bouncer；否则使用 iptables bouncer。

如果服务器有自定义服务会 `flush ruleset`，每次重载该防火墙后都需要重新检查 CrowdSec bouncer，因为它维护的是自己的防火墙表 / 集合。

## Windows 本机 MCP

当前本机入口：

- 小红书：`127.0.0.1:18061`
- Fantasy Grounds：`127.0.0.1:18062`

启动脚本现在会自动调用：

`scripts/veyr-mcp-local-security.ps1`

它会把 `$HOME\.veyr` 和对应 `*-local-token.txt` 的 ACL 收紧到：

- 当前 Windows 用户；
- LocalSystem；
- 本机 Administrators。

不会自动开放 Windows 入站防火墙端口。

本机检查：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\veyr-mcp-local-audit.ps1
```

任何 MCP 监听如果出现在 `0.0.0.0`、局域网地址或公网地址，审计都会报警；正常状态只接受 `127.0.0.1` / `::1`。

## Fantasy Grounds Cloudflare Relay

Fantasy Grounds 的 `scripts/veyr-fgu-local-tunnel.ps1` 文件名为了兼容旧习惯保留，但内部已经不调用 SSH。它使用 .NET `ClientWebSocket` 主动连接 Cloudflare Worker：

- 本机 MCP：`127.0.0.1:18062/mcp`；
- Relay：`wss://just.h24037702.workers.dev/api/fgu-relay/agent`；
- Veyr Endpoint：`https://just.h24037702.workers.dev/api/fgu-relay/mcp`；
- 网络闪断后自动重连；
- 本机不开放公网入站端口；
- `X-API-Key` 不写入 URL。

因此 VPS SSH 断开不会再连带切断 Fantasy Grounds。

## 常规审计

VPS：

```bash
sudo bash scripts/vps-security-audit.sh
```

Windows：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\veyr-mcp-local-audit.ps1
```

安全层以“可失效降级”为原则：CrowdSec 出问题时，现有 nftables/UFW、Fail2ban、Caddy 与 loopback MCP 仍可独立工作；Fantasy Grounds Relay 与 VPS SSH 相互独立。
