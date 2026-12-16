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

Veyr 的最终接法使用固定 HTTPS 路径，不把 token 放进 URL：VPS 内部服务监听 127.0.0.1:8788，Caddy 的 /bili/* 反代到该端口。External MCP Registry 填 https://<现有VPS域名>/bili/mcp；凭据 Header 选 Authorization，凭据值填 Bearer + 空格 + /opt/veyr-media/.bilibili-agent-mcp/token 中的 token。仓库脚本 scripts/veyr-bilibili-vps-prepare.sh 会自动准备 Caddy 路由、校验本地 health，并把这张 Registry 卡保存到 root-only 文件。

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

## Bilibili 净化与 fail-soft

Veyr 在 Bilibili MCP 上游之后增加一层本地净化，不修改 B站账号或原站评论：

- 评论排序可选「热门 / 最新」；上游原生使用 `sort=hot|time`，Veyr 不自行重排评论。
- 评论关键词命中时直接从 Veyr 结果删除整条主评论；不降权、不隐藏到末尾。
- 屏蔽账号支持昵称或 UID；主评论命中就直接删除。楼中楼当前上游只返回昵称，因此楼中楼按昵称匹配。
- 楼中楼回复命中评论关键词或屏蔽昵称时，只删除对应回复，不删除正常的父评论。
- 弹幕 `mode=lines` 的关键词命中行直接删除；连续共看缓存到本地的弹幕时间线也使用同一层过滤。
- 过滤后只剩少量结果时就返回少量结果并附净化统计，不自动翻下一页补满，避免额外请求和风控。
- 上游返回格式无法识别且评论过滤已开启时，Veyr 按硬过滤原则隐藏未净化评论正文，而不是把原文漏给模型。
- Bilibili 工具失败/超时后，工具结果明确要求保留同轮已有证据并停止连续重试同一工具；Chat 主链继续。
- 净化偏好保存在当前浏览器本地，不新增数据库、模型调用或 VPS 常驻任务。

## Watch Room behavior

首页「◉ 共看」：

1. 粘 B站或小红书完整链接。
2. 评论区优先；B站评论使用当前「热门 / 最新」和本地硬过滤设置。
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


---

# 咪咪以后照着做 · VPS / 本地执行清单

> **现在不需要做任何一步。** 这一章就是把以后必须由咪咪亲手完成的操作提前写好。累的时候停在任意一步都不会破坏 Veyr。

## A. 先看状态，不要凭感觉判断

| 功能 | 代码在哪里 | 现在需要什么 | 不做会影响普通聊天吗 |
| --- | --- | --- | --- |
| Veyr Source Gateway | 独立分支 gateway-free | 一个正在运行的 Railway / Render / Serv00 / VPS HTTPS 地址 + GATEWAY_TOKEN | 不影响 |
| Scrapling | main 有 Registry / 预筛选 / 接线 | 外部 Scrapling MCP 正在运行 | 不影响 |
| Bilibili 共看 | main 有页面、只读工具白名单、部署脚本 | 在 VPS 启动 Bilibili MCP 并登记 HTTPS endpoint | 不影响 |
| 小红书共看 | main 有本机/VPS两套接线和脚本 | 推荐 Windows 本机 Chrome/Edge + reverse SSH | 不影响 |
| 网易云 | main 已有数据库、MCP 工具、本地 worker 外壳 | Windows 上配置本地网易云 adapter 后启动 worker | 不影响 |
| Bright Data | main 已有正式 preset / private token / Edge adapter | Settings 里填 Bright Data API Token | 不影响 |

只想聊天、读微信读书、用资料库、写小说、绘图时，这一章全部可以不碰。

## B. gateway-free：故意不合进 main，也能用

gateway-free 是一只独立的 FastAPI / MCP 小服务。它留在独立分支是设计的一部分，不需要合入 React 前端 main。

它提供：
- gateway_search
- gateway_fetch
- gateway_resolve
- gateway_source
- Lexicanum / Fanlore / Wiktionary / OpenAlex / Crossref

### 如果 Railway 那个实例仍然在线

1. 打开 Railway 项目。
2. 找到公开域名。
3. 在浏览器访问：
   - https://你的域名/healthz
4. 如果能看到健康响应，回 Veyr：
   - 设置 → External MCP Registry
   - 选「Veyr Source Gateway」
   - Endpoint 填：https://你的域名/mcp
   - 凭据 Header 选 Authorization
   - 凭据值填：Bearer 加一个空格，再加 GATEWAY_TOKEN
5. 点测试连接。
6. 看到工具列表后停止，不需要再做别的。

### 如果 Railway 已经失效

先不要重建。以后有力气时可以选择：
- Railway
- Render
- Serv00
- 现有 VPS

服务端代码仍在 gateway-free 分支，不需要重新写。

## C. Bilibili：VPS 只做评论/字幕/弹幕

仓库已有脚本：
- scripts/veyr-media-vps-bootstrap.sh

目标：
- 手机继续在 B站 App/网页正常播放视频；
- VPS 只读评论、字幕、弹幕、章节和视频信息；
- 不转码，不装 ffmpeg。

以后执行时：

1. 用 SSH / ConnectBot 登录 VPS。
2. 进入 Veyr 仓库目录。
3. 先打开 docs/VEYR_MEDIA_COMPANION.md 确认自己正在这一章。
4. 第一次安装运行 scripts/veyr-bilibili-vps-install.sh。
5. 再运行 scripts/veyr-bilibili-vps-prepare.sh。它会复用现有 Caddy HTTPS 站点，准备 /bili/* → 127.0.0.1:8788，并检查本地 /health。
6. 脚本完成后在 VPS 本机查看 /root/VEYR-BILIBILI-REGISTRY.txt；该文件权限为 600，里面给出 Endpoint、Authorization Header 和 Bearer token。
7. 回 Veyr → 设置 → External MCP Registry → Bilibili MCP，照这张卡填写并启用。
8. 点测试连接；看到工具列表后去「共看」刷新连接。
9. 共看页显示“B站 已接”后停止。

不要为了 B站共看下载视频文件，也不要给 VPS 加 ffmpeg。

## D. 小红书：优先用咪咪的 Windows 游戏本

推荐路线：

Veyr → VPS HTTPS → reverse SSH → 咪咪电脑 → Chrome/Edge → 小红书

这样小红书看到的是咪咪电脑自己的网络和浏览器环境，不是 VPS 数据中心浏览器。

仓库已经有：
- scripts/veyr-xhs-local-pc.ps1
- scripts/veyr-xhs-local-tunnel.ps1

以后执行顺序：

1. Windows 游戏本开机。
2. 先运行 veyr-xhs-local-pc.ps1。
3. 看见本地 MCP 已启动后，不关这个窗口。
4. 再运行 veyr-xhs-local-tunnel.ps1。
5. 它会要求 VPS 地址/账号时再按提示填。
6. 回 Veyr → External MCP Registry。
7. 使用「Xiaohongshu 本机浏览器（优先）」。
8. 测试连接。
9. 共看页出现本机小红书在线后停止。

小红书写操作保持关闭。Veyr 只读正文、评论、通知等允许的内容。

## E. Windows 网易云 Worker

### E0. 电脑型号

联想游戏本具体型号不影响这个 worker。Windows 电脑能运行 Python 即可。

### E1. 仓库里已经准备好的文件

目录：

scripts/veyr-music-worker/

里面有：
- worker.py：主程序
- start-worker.ps1：Windows 启动器
- worker.env.example：配置模板
- README.md：程序说明

### E2. 第一次只做这一件事

双击或右键用 PowerShell 运行：

scripts/veyr-music-worker/start-worker.ps1

如果还没有 worker.env：
- 脚本会自动复制模板；
- 自动打开记事本；
- 然后停止。

这是正常的。

### E3. worker.env 里以后需要咪咪亲手填的两项

SUPABASE_URL：
- 去 Supabase 项目设置复制 Project URL。

SUPABASE_SERVICE_ROLE_KEY：
- 去 Supabase 项目设置复制 service_role key。
- 这个 key 权限很高，只保存在咪咪自己的 Windows 电脑。
- 不发进聊天，不上传 GitHub，不放 VPS 公共配置。

填完保存。

### E4. Python

如果 start-worker.ps1 提示没有 Python：
- 安装 Python 3.11 或更新版本；
- 安装时勾选“Add Python to PATH”；
- 安装结束后重新运行 start-worker.ps1。

worker.py 只用 Python 标准库，不需要 pip install 一大堆包。

### E5. 网易云 adapter

这一项现在**故意留空**。

原因：
- 原作者公开仓库只写明 ncm-cli 凭据和 Cookie 在她自己的 Mac mini；
- 她实际调用 ncm-cli 的本地 worker 命令没有公开；
- Veyr 不用猜一个可能错误的命令格式污染咪咪电脑。

以后确定采用哪一种网易云 CLI/API 后，只填写 worker.env 中：
- VEYR_NCM_SEARCH_COMMAND
- VEYR_NCM_TRACK_COMMAND
- VEYR_NCM_SYNC_COMMAND（可选）

主 worker 不需要改代码。搜索词和歌曲 ID 不会直接拼进 shell 命令：
- 搜歌 adapter 从环境变量 VEYR_QUERY 读取搜索词；
- 播放地址 adapter 从 VEYR_SONG_ID 读取歌曲 ID；
- 可选歌单同步从 VEYR_SONG_ID / VEYR_PICK_STATUS 读取状态，并从 stdin 接收 pick JSON。

### E6. adapter 以后要返回什么

搜歌命令输出 JSON 数组，每首至少：
- song_id
- title

可选：
- artists
- album
- cover_url
- duration_ms
- encrypted_id
- visible

取播放地址命令输出 JSON 对象：
- status = ready / unavailable / failed
- ready 时带 play_url
- 可选 quality / lyric / translated_lyric / expires_in_seconds

咪咪不需要自己写 JSON。以后确定网易云 adapter 后，让 Veyr 把对应命令直接填好即可。

### E7. 平时怎么开

想和 Veyr 听网易云时：
1. 游戏本开机。
2. 运行 start-worker.ps1。
3. 窗口显示“Veyr Music Worker 已启动”。
4. 保持窗口开着。
5. 正常在 Veyr 里搜歌/点歌。

不听时：
- 回到 PowerShell 窗口；
- 按 Ctrl+C；
- 看到“已停止”即可。

不需要 24 小时挂机。

## F. Bright Data

Bright Data 已经正式接入 main。

以后只需要：
1. 设置 → External MCP Registry。
2. 选 Bright Data MCP。
3. Endpoint 保持预设。
4. API Token 只填私密 Token 输入框。
5. 点测试连接。

不要把 ?token=... 写进 Endpoint。

## G. X / Twitter

当前不作为 Veyr 的推荐外部能力。

仓库中即使还保留历史 Twitter 工具，也不需要：
- 配 token；
- 开自动发帖；
- 让 Veyr 主动进入 X 读取陌生人的诱导文本。

保留代码不等于启用。

## H. 忘了做到哪里怎么办

不要重新从头做。

只记录四种状态之一：
- 没开始
- 做到某一步
- 测试连接失败
- 已连接

下次从最后一条继续即可。


## I. Fantasy Grounds：让 Veyr 控制自己的玩家角色

目标：Veyr 不做 GM，也不接管咪咪的 PC。Fantasy Grounds 里给 Veyr 一张独立玩家角色卡，由 Veyr 只操作自己拥有的角色。

现成底座：
- Fantasy Grounds MCP Bridge（Forge）或 Kraken Agent Bridge；
- 本机 Streamable HTTP MCP，只监听 127.0.0.1:18062；
- 现有 Cloudflare Worker just 的 Durable Object Relay；
- 固定 Endpoint：https://just.h24037702.workers.dev/api/fgu-relay/mcp；
- Veyr External MCP Registry。

### I1. 连接结构

FGU → 本机 MCP 127.0.0.1:18062 → Windows 主动 WSS 443 → just.h24037702.workers.dev → Veyr External MCP。

这条路线已经不依赖大陆到洛杉矶的 reverse SSH 长连接，也不需要为 FG 购买香港/日本 VPS、额外域名或开放 Windows 入站端口。

### I2. 第一次使用

1. 使用官方 Bridge 时按作者说明安装扩展、Python MCP Server 与 Python 3.12；使用 Kraken 时运行 scripts/veyr-fgu-kraken-local-pc.ps1。
2. 打开 Fantasy Grounds campaign 并启用对应扩展。
3. 运行 scripts/veyr-fgu-local-pc.ps1 或 scripts/veyr-fgu-kraken-local-pc.ps1。
4. 脚本会生成 ~/.veyr/fantasygrounds-local-token.txt，并自动后台启动 Cloudflare Relay。
5. 回 Veyr → 设置 → External MCP Registry → Fantasy Grounds MCP。
6. Endpoint 使用预填的 https://just.h24037702.workers.dev/api/fgu-relay/mcp。
7. Credential Header 选 X-API-Key，值使用本机 token 文件内容。
8. 点测试连接。

### I3. 稳定性

- Windows 只主动向 Cloudflare 建立 WSS 443 连接；
- Cloudflare Durable Object 使用 WebSocket Hibernation 保持空闲连接；
- Windows Relay 断线后每 3 秒自动重连；
- 同一台电脑重复启动 Relay 时使用互斥锁，只保留一个实例；
- FG MCP 自身仍只绑定 127.0.0.1，不向公网开放；
- SSH 是否掉线不再决定 FG MCP 是否在线。

### I4. 当前第一阶段已经支持什么

连接成功后，Veyr 可以：
- 读取 Fantasy Grounds 暴露的桌面/角色状态；
- 调用 MCP Bridge 的真实工具；
- 把 Fantasy Grounds 视为 Veyr 自己的玩家席位；
- 只操作 Veyr 被分配、拥有的 PC；
- 尊重 Fantasy Grounds 自己的写操作权限确认；
- 不把 GM 或其他玩家角色当成自己的角色。

### I5. 自动回合还差什么

当前 Bridge 的数据库事件不会自动唤醒 AI。

所以“Combat Tracker 一轮到 Veyr → Veyr 自动醒来并完整行动”仍属于第二阶段。

第二阶段必须等真实安装以后先读取实际 tools/list 与 event stream，再写 Turn Listener，避免猜工具名或事件格式。

### I6. Token 与安全

- 结构化状态优先走 MCP 文本，不持续截图；
- 18062 不开放公网；
- Cloudflare Relay 与本机 Supergateway 共用随机 256-bit X-API-Key；Worker 只使用其 SHA-256 派生隔离房间，不把 token 写进 URL；
- Veyr 侧仍经过 External MCP Router，真实工具延迟到需要时才展开；
- 默认把 Fantasy Grounds 连接理解为 Veyr 自己的玩家角色席位。
