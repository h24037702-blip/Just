# Veyr 部署与兼容指南

这份文档说明如何部署 Veyr，以及为什么仓库里仍会看到少量历史 `hamster_*` / `syzygy_*` 标识。

## 1. 部署组成

Veyr 分为三层：

1. **Cloudflare Workers + Static Assets**：React/Vite 前端。
2. **Supabase**：Postgres、RLS、Private Storage、Edge Functions。
3. **可选本地 Runtime**：只有需要本机 CLI、WeChat、打印等能力时才需要；缺失不会影响普通 Chat / Library / RAG。

GitHub 仓库可以保持 Private。Veyr 不使用 GitHub Pages 作为前端托管。

## 2. Supabase

新项目：

1. 新建 Supabase project。
2. 建立站主账号并取得 `auth.users.id`。
3. 应用 `supabase/schema.sql`。
4. 配置前端 `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`。
5. 配置 Edge Secrets。
6. 部署 `supabase/functions/**`。

已有项目必须先核对 migration history，再应用新增 migration；不要为了省步骤直接重置数据库。

## 3. Provider

Canonical 模型配置：

```text
llm_providers
enabled_models
```

`providers / provider_models` 只允许作为 legacy adapter / migration 来源存在。

每个 `llm_providers.secret_name` 对应一个 Supabase Edge Secret。不要把真实 API key 写进前端、SQL migration 或 GitHub 文件。

## 4. Library / RAG

Library 与 Stash 不合表：

- Stash = 人类整理层。
- Library = 文件、解析、chunks、FTS、embeddings、RAG。

支持 TXT / Markdown / PDF / DOCX / EPUB。解析采用可恢复 job；Embedding 支持 missing / resume / pause / rebuild，并以 `chunk_id + embedding_profile_id + content_hash` 保证幂等。

## 5. Cloudflare 前端

Cloudflare Git 集成监听 `main`：

```text
Build command: npm run build -- --base=/
Output: dist
```

`wrangler.jsonc` 是同一套 Static Assets 配置的仓库版本。

## 6. GitHub Actions

主分支至少要通过：

```text
npm run check
npm test
npm run build -- --base=/
```

如果设置了：

```text
SUPABASE_PROJECT_REF
SUPABASE_ACCESS_TOKEN
```

Edge workflow 才会执行 Supabase Functions 自动部署；否则跳过部署而不是把验证标红。

## 7. Web Search

Web Search 是独立 adapter，不属于 LLM Provider registry。

设置表只保存：启用状态、Brave/Tavily 选择、默认结果数。密钥只存 Edge Secrets：

```text
BRAVE_SEARCH_API_KEY
TAVILY_API_KEY
```

不允许从前端提交任意 endpoint 或任意 secret 名。

## 8. Legacy compatibility IDs

以下名字可能仍存在，**不要为了改品牌直接全局替换**：

```text
hamster-mcp
HAMSTER_MCP_KEY
syzygy_commands
syzygy_posts
api_syzygy
codex_cli_syzygy
claude_code_cli_syzygy
hamster-home-db
/hamster-console
```

这些是数据库协议、MCP endpoint、sender/target role、IndexedDB 或旧链接兼容 ID。Veyr 会在显示层使用新名称，同时继续识别旧 ID。

## 9. 前端本地设置迁移

新版本使用 `veyr.*` localStorage key。首次读取会兼容旧 key 并写入新 key。IndexedDB 图片库名称暂时保留旧名，因为直接改名会让历史图片缓存像“丢失”一样不可见。

## 10. 验收

每批功能合入前至少执行：

```bash
npm run check
npm test
npm run build -- --base=/
```

然后只看当前 HEAD 的 Actions：

```bash
gh run list --commit "$(git rev-parse HEAD)" --limit 20
```

不要用旧提交的红叉判断当前版本。

## 11. Upstream / License

Veyr 保留 `LICENSE` 中的 MIT 上游版权声明。那是法律兼容信息，不是当前产品品牌；不要删除许可证要求保留的版权与许可文本。
