<p align="center">
  <img src="./Banner.png" alt="Veyr" width="100%" />
</p>

# Veyr

Veyr 是一个私有、单用户优先的个人 AI 工作台。它把长期聊天、分支会话、记忆、资料库、RAG、RP、时间轴、待办、备忘录、图像资产、MCP 工具与可选的本地 Runtime 放在同一套可自托管架构里。

当前前端部署使用 **Cloudflare Workers + Static Assets**；数据库、Storage 与 Edge Functions 使用 **Supabase**；GitHub 私密仓库负责源码、CI 验证和可选的 Edge 自动部署。

## 当前主干能力

- **Chat**：流式对话、编辑并分支、assistant sibling regenerate、分支切换/安全删除、长线程分页与完整 branch path 重建。
- **Prompt**：`conversation_profiles → generation_ports → prompt_templates`，支持 identity / style / rules 与会话级 Skills。
- **Provider**：`llm_providers + enabled_models` 为 canonical；capabilities、context length、reasoning 与默认模型统一管理。
- **Memory / Archive**：长期记忆、ChatGPT `conversations.json` 树形导入、跨线程与中文旧聊天检索。
- **Library**：TXT/Markdown/PDF/DOCX/EPUB 可恢复解析、扫描 PDF 视觉 OCR、FTS / substring / trigram / vector Hybrid RAG、chunk neighbors；内置按 chunk 阅读器、本文搜索与搜索命中直达。
- **Embeddings**：缺失补建、续建、暂停、重建、profile 切换保护与单文件索引。
- **MCP**：主工具箱、Library MCP 与可选 Web Search MCP；某个 server 失败时其余工具继续工作。
- **Vision / Image**：私有 chat assets、分支相关引用、模型 capability 校验、临时签名 URL、多协议 vision 与图片 Provider adapter。
- **Context**：只读 Context Inspector、手动上下文排除，不删除历史消息；Inspector 快照可直接复制或导出 JSON。
- **Skills**：复用版本化 `prompt_templates`，按 session 选择启用，不另造第四套 Prompt 数据库；支持 `veyr-skills-v1` 整包导入/导出。
- **Web Search**：Brave / Tavily 固定 adapter；密钥只存在 Edge 环境，普通 Chat 在搜索不可用时正常降级；搜索页可分别开关聊天原话 / Library / Web 三路来源。

## 首页结构

新安装默认使用两页高频入口：

- Page 1：聊天 / 资料库、记忆 / 图像、RP / 今天、设置 / 导出
- Page 2：搜索 / 备忘、时间轴 / 待办、Wiki / 小说、议事厅 / 运行台

旧 Forum、Letters、Lounge、Wallet、Feed、Snacks、旧 Knowledge 页面仍保留路由和数据兼容，但不再属于默认首页。用户已经手动调整过的首页顺序不会被强制覆盖。

编辑首页时可以从**应用库**重新加入这些退休入口，也可以移除当前页图标；因此默认首页保持干净，同时旧功能仍可随时恢复。

## 架构

```text
Browser / PWA
  ├─ React + Vite
  ├─ Chat / Stash / Library / RP / Images / Search
  └─ MCP client aggregation
          ↓
Supabase
  ├─ Postgres + RLS
  ├─ Private Storage
  └─ Edge Functions
       ├─ conversation-dispatch / openrouter-chat
       ├─ Library parser / embedding worker / Library MCP
       ├─ Web Search MCP
       └─ legacy compatibility MCP endpoints

Cloudflare Workers + Static Assets
  └─ frontend deployment from main
```

### Stash 与 Library

两者只在前端体验上联通，数据生命周期保持分离：

- **Stash**：人看的收纳、标签、文件夹、收藏与备忘。
- **Library**：机器处理的文件原件、解析、chunks、FTS、embeddings 与 RAG。

Stash 条目、聊天附件都可以显式“提升到资料库”；删除人类侧收藏不会隐式删除机器索引。

Library 文件可直接进入内置 Reader；全局 Search 的 Library 命中会跳到对应 chunk，Reader 内还可继续在当前文件中搜索、跳 chunk、复制当前可见窗口，并在本机记住每本文件的上次阅读位置。图像库里的稳定 asset id 也可以一键带回 Chat 作为引用，不复制原图。

## 本地开发

```bash
npm install
npm run dev
npm run check
npm test
npm run build -- --base=/
```

Node 要求见 `package.json#engines`。

### 前端环境变量

```text
VITE_SUPABASE_URL
VITE_SUPABASE_ANON_KEY
```

### Edge Secrets

具体函数按需配置。常用包括：

```text
VEYR_OWNER_USER_ID
SUPABASE_SECRET_KEYS
<LLM provider secret name>
BRAVE_SEARCH_API_KEY        # 可选
TAVILY_API_KEY              # 可选
HAMSTER_MCP_KEY             # legacy MCP protocol compatibility
```

`HAMSTER_MCP_KEY` 等旧名称属于已经部署的协议兼容 ID，不代表当前产品品牌；不要仅为改名破坏既有客户端和数据库。

## 部署

### Frontend

前端使用 Cloudflare Workers + Static Assets。Cloudflare Git 集成监听 `main`：

```text
build: npm run build -- --base=/
assets: dist
```

根目录 `wrangler.jsonc` 保存同一套 Static Assets 配置。

### Supabase

新部署先应用 `supabase/schema.sql`；现有部署按 migration 顺序增量升级。Edge Functions 可手工部署：

```bash
supabase link --project-ref <PROJECT_REF>
supabase functions deploy
```

GitHub Actions 中只有在 `SUPABASE_PROJECT_REF` 与 `SUPABASE_ACCESS_TOKEN` 都存在时才自动部署 Edge；缺少凭据时验证仍会运行，但部署会跳过。

> 不要在不核对 migration history 的情况下，对已有数据库盲目执行全量 `db push`。

本项目把最终远端变更清单固定在 [`docs/VEYR_SUPABASE_RELEASE_LEDGER.md`](./docs/VEYR_SUPABASE_RELEASE_LEDGER.md)。在正式发布窗口之前，纯前端开发不需要反复进入 Supabase。

## MCP

当前静态快照：**8 MCP servers / 116 tools**。inventory 由 `npm run mcp:inventory` 生成并由测试约束；主干包含 Veyr Library 与 Web Search MCP。历史 `hamster-*-mcp` 名称属于兼容 endpoint，暂不物理改名。

## Legacy compatibility

Veyr 源自一个较早的 MIT 项目，因此仓库中仍有一批不能贸然重命名的内部 ID，例如：

- `hamster-mcp` / `HAMSTER_MCP_KEY`
- 某些 `syzygy_*` 数据表、sender key、target role
- IndexedDB `hamster-home-db`
- 旧 `/hamster-console` 路由 alias

新代码不再把这些名称作为产品显示名。兼容层保留是为了让历史数据、Storage、MCP 客户端和本地 Runtime 不断链。

## Debug files

Codespaces 中可长期保留以下本地日志，它们已被 `.gitignore` 排除：

```text
failed-log.txt
check-log.txt
verify-log.txt
latest-failures.txt
current-head-failures.txt
```

## License / upstream

代码继续遵循仓库中的 MIT `LICENSE`。该文件保留上游版权声明，这是许可证要求，也是兼容来源记录；Veyr 的产品名称、界面、当前架构与私有配置不使用上游项目名作为品牌。
