import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')

test('Watch Room is a first-class Veyr surface and survives Home migration', () => {
  const app = read('src/App.tsx')
  const home = read('src/pages/HomePage.tsx')
  const layout = read('src/storage/homeLayout.ts')
  const page = read('src/pages/WatchRoomPage.tsx')
  const css = read('src/pages/WatchRoomPage.css')

  assert.match(app, /path="\/watch"/u)
  assert.match(home, /id: "watch", defaultEmoji: "◉", label: "共看", route: "\/watch"/u)
  assert.match(layout, /VEYR_HOME_LAYOUT_VERSION = 10/u)
  assert.match(layout, /'chat', 'rp', 'watch', 'draw'/u)
  assert.match(layout, /hasWatchRoom/u)
  assert.match(page, /VEYR · WATCH ROOM/u)
  assert.match(page, /先看评论区/u)
  assert.match(page, /读字幕/u)
  assert.match(page, /读正文/u)
  assert.match(page, /xsec_token/u)
  assert.match(css, /min-height:\s*100dvh/u)
})

test('Bilibili purification is hard-delete, user-configurable, and shared by Chat and Watch Room', () => {
  const page = read('src/pages/WatchRoomPage.tsx')
  const css = read('src/pages/WatchRoomPage.css')
  const mcp = read('src/lib/mcpTools.ts')
  const routing = read('src/lib/externalMcpRouting.ts')
  const purification = read('src/lib/bilibiliPurification.ts')

  assert.match(page, /B站净化/u)
  assert.match(page, /评论硬删关键词/u)
  assert.match(page, /弹幕硬删关键词/u)
  assert.match(page, /屏蔽账号/u)
  assert.match(page, /<option value="hot">热门<\/option>/u)
  assert.match(page, /<option value="time">最新<\/option>/u)
  assert.match(page, /不降权、不补位刷下一页/u)
  assert.match(css, /\.watch-room-bili-clean/u)

  assert.match(mcp, /applyBilibiliPreferencesToArguments/u)
  assert.match(mcp, /purifyBilibiliToolResult/u)
  assert.match(mcp, /withBilibiliFailSoftNote/u)
  assert.match(routing, /Bilibili.*hard-filter policy/iu)

  assert.match(purification, /policy: 'hard-delete'/u)
  assert.match(purification, /removedComments/u)
  assert.match(purification, /removedReplies/u)
  assert.match(purification, /removedDanmaku/u)
  assert.match(purification, /不自动追加翻页/u)
  assert.doesNotMatch(purification, /score|weight|降权/iu)
})

test('Bilibili continuous watch batches subtitles locally without polling the MCP', () => {
  const page = read('src/pages/WatchRoomPage.tsx')
  const buffer = read('src/lib/bilibiliWatchBuffer.ts')

  assert.match(page, /连续共看 · 低调用/u)
  assert.match(page, /prepareBilibiliWatch/u)
  assert.match(page, /parseBilibiliSubtitleTranscript/u)
  assert.match(page, /buildBilibiliWatchBatch/u)
  assert.match(page, /翻到下一批不会再次请求 B站/u)
  assert.match(buffer, /BILI_WATCH_MIN_WINDOW_SECONDS = 15/u)
  assert.match(buffer, /BILI_WATCH_MAX_WINDOW_SECONDS = 45/u)
  assert.match(buffer, /BILI_WATCH_TARGET_CHARS = 1200/u)
  assert.match(buffer, /BILI_WATCH_MAX_CHARS = 1800/u)
  assert.match(buffer, /\[\$\{cue\.timestamp\}\] \$\{cue\.text\}/u)
})

test('media MCP presets stay read-only inside Veyr', () => {
  const panel = read('src/components/ExternalMcpSettingsPanel.tsx')
  const mcp = read('src/lib/mcpTools.ts')
  const app = read('src/App.tsx')

  assert.match(panel, /Bilibili MCP/u)
  assert.match(panel, /Xiaohongshu 本机浏览器（优先）/u)
  assert.match(panel, /Xiaohongshu VPS（备用）/u)
  assert.match(mcp, /MEDIA_READ_ONLY_TOOL_ALLOWLISTS/u)
  assert.match(mcp, /bili_comments/u)
  assert.match(mcp, /bili_subtitles/u)
  assert.match(mcp, /get_feed_detail/u)

  const allowlist = mcp.slice(
    mcp.indexOf('const MEDIA_READ_ONLY_TOOL_ALLOWLISTS'),
    mcp.indexOf('const allowExternalTool'),
  )
  assert.doesNotMatch(allowlist, /bili_watch_later_edit|bili_reply|publish_content|post_comment_to_feed|like_feed|favorite_feed/u)

  assert.match(app, /bilibili\\.com/u)
  assert.match(app, /b23\\.tv/u)
  assert.match(app, /xiaohongshu\\.com/u)
  assert.match(app, /xhslink\\.com/u)
})

test('2GB media bootstrap reuses the hardened read-only Bilibili installer and does not install ffmpeg', () => {
  const script = read('scripts/veyr-media-vps-bootstrap.sh')
  const bili = read('scripts/veyr-bilibili-vps-install.sh')
  const doc = read('docs/VEYR_MEDIA_COMPANION.md')

  assert.match(script, /veyr-bilibili-vps-install\.sh/u)
  assert.match(bili, /BILIBILI_ALLOW_WRITE=false/u)
  assert.match(bili, /MemoryMax=480M/u)
  assert.match(bili, /BILI_PORT="\$\{VEYR_BILI_PORT:-8788\}"/u)
  assert.match(bili, /BILI_REF="\$\{VEYR_BILI_REF:-[a-f0-9]{40}\}"/u)
  assert.match(bili, /npm ci/u)
  assert.match(script, /Xiaohongshu is intentionally ON-DEMAND/u)
  assert.doesNotMatch(script, /apt-get[^\n]*ffmpeg|apt[^\n]*install[^\n]*ffmpeg/u)

  assert.match(doc, /手机直接/u)
  assert.match(doc, /评论/u)
  assert.match(doc, /字幕/u)
  assert.match(doc, /不安装 ffmpeg/u)
  assert.match(doc, /小红书.*按需/u)
})


test('Xiaohongshu reads have a conservative client-side account-risk guard', () => {
  const mcp = read('src/lib/mcpTools.ts')
  const guard = read('src/lib/xhsRiskGuard.ts')
  assert.match(mcp, /checkXhsRiskGate/u)
  assert.match(mcp, /recordXhsCallStarted/u)
  assert.match(mcp, /recordXhsOutcome/u)
  assert.match(guard, /search_feeds: 3 \* 60 \* 1000/u)
  assert.match(guard, /GLOBAL_MIN_INTERVAL_MS = 20 \* 1000/u)
  assert.match(guard, /MAX_CALLS_PER_HOUR = 8/u)
  assert.match(guard, /RISK_BLOCK_MS = 12 \* HOUR_MS/u)
  assert.match(guard, /300011/u)
  assert.match(guard, /不会自动重试/u)
})


test('Xiaohongshu tools stay hidden until the user temporarily arms them', () => {
  const panel = read('src/components/ExternalMcpSettingsPanel.tsx')
  const mcp = read('src/lib/mcpTools.ts')
  const guard = read('src/lib/xhsRiskGuard.ts')
  assert.match(panel, /小红书账号保护/u)
  assert.match(panel, /临时允许 30 分钟/u)
  assert.match(panel, /现在锁定/u)
  assert.match(mcp, /xhsLocked/u)
  assert.match(mcp, /isXhsAutoReadArmed/u)
  assert.match(guard, /armedUntil/u)
  assert.match(guard, /DEFAULT_ARM_MS = 30 \* 60 \* 1000/u)
  assert.match(guard, /不会自动续期/u)
})

test('local Xiaohongshu browser is preferred over the VPS fallback', () => {
  const mcp = read('src/lib/mcpTools.ts')
  const panel = read('src/components/ExternalMcpSettingsPanel.tsx')
  assert.match(mcp, /xiaohongshu_local/u)
  assert.match(mcp, /localXhsReady/u)
  assert.match(mcp, /vpsXhsSuppressed/u)
  assert.match(mcp, /isXhsSlug/u)
  const watch = read('src/pages/WatchRoomPage.tsx')
  assert.match(watch, /ext_xiaohongshu_local__/u)
  assert.match(panel, /本机浏览器（优先）/u)
  assert.match(panel, /VPS（备用）/u)
})

test('local Xiaohongshu bridge scripts remain available and QR login stays guarded', () => {
  const mcp = read('src/lib/mcpTools.ts')
  const pc = read('scripts/veyr-xhs-local-pc.ps1')
  const tunnel = read('scripts/veyr-xhs-local-tunnel.ps1')
  assert.match(mcp, /get_login_qrcode/u)
  assert.match(pc, /supergateway/u)
  assert.match(pc, /127\.0\.0\.1/u)
  assert.match(pc, /search_feeds/u)
  assert.match(tunnel, /ServerAliveInterval=30/u)
  assert.match(tunnel, /-R/u)
})


test('Bilibili VPS prepare script finishes Caddy and private Registry wiring', () => {
  const prepare = read('scripts/veyr-bilibili-vps-prepare.sh')
  const panel = read('src/components/ExternalMcpSettingsPanel.tsx')
  assert.match(prepare, /handle_path \/bili\/\*/u)
  assert.match(prepare, /reverse_proxy 127\.0\.0\.1:\$\{BILI_PORT\}/u)
  assert.match(prepare, /\/opt\/veyr-media/u)
  assert.match(prepare, /VEYR-BILIBILI-REGISTRY\.txt/u)
  assert.match(prepare, /Credential header: Authorization/u)
  assert.match(prepare, /Credential value: Bearer \$\{TOKEN\}/u)
  assert.match(prepare, /BILIBILI_MCP_PUBLIC_URL/u)
  assert.match(prepare, /BILIBILI_MCP_PUBLIC_URL=\$\{PUBLIC_URL\}/u)
  assert.doesNotMatch(prepare, /BILIBILI_MCP_PUBLIC_URL=.*\\\$\{PUBLIC_URL\}/u)
  assert.match(prepare, /caddy validate/u)
  assert.match(panel, /\/bili\/mcp/u)
  assert.match(panel, /Bearer <Bilibili token>/u)
  assert.match(panel, /token 不放 URL/u)
})
