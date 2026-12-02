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

推荐：
- https://github.com/xpzouying/xiaohongshu-mcp
- Linux x64 有预编译二进制
- MCP 默认 http://127.0.0.1:18060/mcp
- 首次会下载约 150MB 无头浏览器
- cookies 默认保存在 ~/.xiaohongshu/cookies.json

Veyr 暴露的读取工具：

- check_login_status
- list_feeds
- search_feeds
- get_feed_detail
- user_profile
- get_unread_count
- list_notifications

发帖、评论、回复、点赞、收藏等写工具不会暴露给 Veyr。

因为小红书服务自身依赖浏览器，2GB VPS 建议：
1. Bilibili 常驻。
2. Xiaohongshu 登录后按需启动。
3. 不同时开多个 browser profile。
4. 不在 VPS 做视频下载、视频处理或高频截图。

External MCP Registry 要求公开 HTTPS endpoint。不要把裸露的 18060 端口直接暴露到公网；应放在已有的 HTTPS 反代 / 访问控制后面。


### Account-risk guard

小红书只读 MCP 仍可能触发平台风控，因此 Veyr 在客户端再加一层保守保护：

- 任意两次小红书读取至少间隔 20 秒；
- `search_feeds` 至少间隔 3 分钟；
- `list_feeds` 至少间隔 1 分钟；
- `get_feed_detail` 至少间隔 30 秒；
- 每小时最多 8 次小红书读取；
- 返回“安全验证 / Account abnormal / 300011 / 第三方工具或脚本 / 风控”等信号时，自动冻结小红书工具 12 小时；
- 返回明确频率限制时，自动冻结 1 小时；
- 风控或限流后不自动重试。

这只是降低调用密度，不能保证主号不被平台限制。主号若要进一步降低“异地 VPS + 无头浏览器”的环境差异，优先考虑项目作者提供的 x-mcp 浏览器插件路线：复用日常 Chrome/Edge 登录态与本地网络，并让操作过程可见、可人工接管。不要把账号密码直接写进 Veyr、仓库或 VPS 脚本；需要授权时使用浏览器已有登录态或平台提供的 token / cookie 会话机制。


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
