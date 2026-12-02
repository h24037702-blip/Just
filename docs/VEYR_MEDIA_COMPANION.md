# Veyr Media Companion · 2GB VPS

## Goal

Veyr 共看采用轻桥接：

- 手机直接在 Bilibili / 小红书原 App 或网页播放、浏览。
- VPS 只读取评论、字幕、正文、元数据和必要的公开互动信息。
- 画面只在需要核对具体时刻时偶尔抓一帧；不持续视觉采样。
- VPS 不代理整条视频流，不安装 ffmpeg，不做视频转码。
- 媒体 MCP 在 Veyr 内只暴露读取工具。

2GB RAM 足够这一设计。Bilibili MCP 可以常驻；小红书因为会启动无头浏览器，建议按需运行，避免同时常驻多个 Chromium 实例。

## Bilibili

推荐：
- https://github.com/Gsxcheng/Bilibili-Agent-mcp
- Node.js >= 18
- remote HTTP mode
- 默认端口 8787 / host 127.0.0.1
- 写操作保持 BILIBILI_ALLOW_WRITE=false
- 不安装 ffmpeg

Veyr 需要的只读工具：

- bili_resolve
- bili_video_info
- bili_comments
- bili_subtitles
- bili_danmaku
- bili_chapters
- bili_search
- bili_hot
- bili_user
- bili_live_room
- bili_account

启动后作者服务会给出带访问 token 的 /mcp/<token> 地址。通过现有 HTTPS 反代或 Cloudflare Tunnel 暴露，再在 Veyr 设置 → External MCP Registry 选择「Bilibili MCP」预设登记。

## Xiaohongshu

### Preferred: local PC browser

主路线使用 `luffy666code/xiaohongshu-mcp`（Apache-2.0）：

- 在咪咪自己的电脑运行；
- 使用本机安装的 Chrome / Edge，可见模式；
- 小红书流量从咪咪电脑的网络出去，不从 VPS 数据中心 IP 出去；
- 项目自身已有 humanize（自然延迟、逐字输入）与安全页识别；
- 不额外叠加第三方 stealth / anti-detect 插件；
- stdio MCP 通过 Supergateway 转成只监听 `127.0.0.1:18061` 的 Streamable HTTP；
- 再由反向 SSH 把本机 18061 映射到 VPS 的 `127.0.0.1:18061`，Caddy 提供 HTTPS；
- Veyr 中使用 slug `xiaohongshu_local`。它在线时自动优先，VPS 版隐藏为备用。

本机桥只暴露读取工具：

- check_login_status
- list_feeds
- search_feeds
- get_feed_detail
- user_profile
- get_unread_count
- list_notifications

仓库自带两个 Windows PowerShell 助手：

- `scripts/veyr-xhs-local-pc.ps1`：安装/更新本机 MCP、编译、生成 API key，并启动只读 Supergateway。
- `scripts/veyr-xhs-local-tunnel.ps1`：把 VPS 的回环端口 18061 反向 SSH 到电脑的 18061。

推荐路径：

`Veyr → VPS HTTPS/Caddy → reverse SSH → Supergateway on PC → local Chrome/Edge → Xiaohongshu`

### Fallback: VPS browser

备用路线继续使用 `xpzouying/xiaohongshu-mcp`：

- Linux x64 有预编译二进制；
- MCP 默认 `http://127.0.0.1:18060/mcp`；
- 只在本机浏览器离线、且咪咪主动临时授权时作为备用。

Veyr 对两条路线都只暴露读取工具；发帖、评论、回复、点赞、收藏等写工具不会暴露。

默认优先级：

1. `xiaohongshu_local` 健康在线时，只暴露本机浏览器工具。
2. 本机离线时，`xiaohongshu` VPS 版才作为备用候选。
3. 两条路线都受 30 分钟手动授权、低频和风控熔断保护。
4. 不同时开多个 browser profile，不做视频下载、视频处理或高频截图。

### Account-risk guard

小红书只读 MCP 仍可能触发平台风控，因此 Veyr 再加一层保守保护：

- 任意两次小红书读取至少间隔 20 秒；
- `search_feeds` 至少间隔 3 分钟；
- `list_feeds` 至少间隔 1 分钟；
- `get_feed_detail` 至少间隔 30 秒；
- 每小时最多 8 次小红书读取；
- 返回“安全验证 / Account abnormal / 300011 / 第三方工具或脚本 / 风控”等信号时，自动冻结小红书工具 12 小时；
- 返回明确频率限制时，自动冻结 1 小时；
- 风控或限流后不自动重试；
- 默认不向聊天暴露小红书工具，只有咪咪手动“临时允许 30 分钟”后才开放，到时自动重新锁定。

这些措施降低风险，但不能保证平台永远不限制账号。当前首选路线已经改为免费开源的本机 Chrome/Edge MCP，减少“异地 VPS + 无头浏览器”的环境差异。账号密码不要写进 Veyr、仓库或 VPS 脚本；登录态只留在电脑本地。

External MCP Registry 使用：

- 本机浏览器：slug `xiaohongshu_local`，endpoint `https://<MEDIA_HOST>/xhs-local/mcp`。
- VPS 备用：slug `xiaohongshu`，endpoint `https://<MEDIA_HOST>/xhs/mcp`。
- 两者都用独立访问凭据，不要共用账号密码。

## Watch Room behavior

首页「◉ 共看」：

1. 粘 B站或小红书完整链接。
2. 评论区优先。
3. B站字幕 / 小红书正文其次。
4. 只有咪咪明确需要核对画面时才使用浏览器截图 / 关键帧。
5. Veyr 不自动下载视频。

Chat 也会识别 bilibili.com / b23.tv / xiaohongshu.com / xhslink.com，并自动开放 External MCP router，因此也可以直接在聊天里贴链接说「维尔看评论区」。

## Memory target

Typical steady-state target on 2GB VPS:

- existing relay: keep current limits
- Bilibili Node MCP: small persistent service
- Xiaohongshu: one browser session on demand
- reserve several hundred MB for OS/page cache
- never add ffmpeg transcoding workers

If memory pressure appears, stop Xiaohongshu first; Bilibili comment/subtitle reading does not require video transcoding.
