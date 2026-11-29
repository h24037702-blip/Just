# Veyr Provider / Media / Release 收口施工单（2026-11-28）

## 施工基线

- Repository: `h24037702-blip/Just`
- Base production branch: `main`
- Repair branch: `veyr-release-provider-repair-20261128`
- Draft PR: #1
- 必须在修复分支或其子分支施工。
- 禁止直接修改 `main`。
- 禁止在施工阶段手动触发生产部署、Supabase migration apply、Cloudflare deploy。
- 先让 PR 校验通过，再由用户决定何时合并与正式发布。

## 已完成，不要回滚

1. 修复 `embedding-provider.ts` 错误 import：`normalizeModelIdForProvider` 直接从 `provider-protocol.ts` 导入。
2. Veyr migration workflow 触发已改为日期无关 `*_veyr_*.sql`。
3. DB sync checkout 已从 `ref: main` 改为触发 SHA。
4. DB sync 不再因普通 release-script 改动自动触发，减少与 Edge workflow 抢部署。
5. Edge migration gate 改为检查整次 push 的 before→SHA，而非只看 HEAD 单 commit。
6. `scripts/edge-import-smoke.mjs` 已改为枚举全部 Edge Function 入口，不再只检查 7 个。
7. `Validate Veyr main` 已加入全 Edge import smoke。
8. Chat Edge 会返回真实 `x-veyr-provider / x-veyr-provider-protocol / x-veyr-model`，客户端将实际 Provider/协议写入 message meta。
9. Image Provider 已复用 canonical model normalization，并拒绝不安全/内网式结果 URL。
10. generate_image 服务端重新 clamp 参考图数量。
11. 已新增 `tests/veyr-release-pipeline-safety.test.mjs` 锁定上述不变量。

---

# A. 最高优先级：统一生产发布链

当前根因：Frontend、Edge、Database 各自有生产 workflow，能形成 Frontend A + Edge B + DB C。

目标：**任何生产版本都必须来自同一个经过验证的 commit SHA。**

建议建立单一 release coordinator：

```
validated main SHA
    ↓
release coordinator
    ├─ checkout validated SHA（绝不 checkout floating main）
    ├─ 检测 migration delta
    ├─ migration preflight（如需要）
    ├─ apply DB（如需要）
    ├─ 全 Edge import/bundle validation
    ├─ deploy Edge（如需要）
    ├─ verify Edge deployment
    ├─ build frontend from SAME SHA
    ├─ deploy Cloudflare frontend
    └─ write release summary / revision
```

硬要求：

- Edge 失败必须阻止 Frontend 发布。
- DB migration 失败必须阻止 Edge 和 Frontend 发布。
- migration commit 必须 DB → Edge → Frontend。
- non-migration Edge commit 必须 Edge → Frontend。
- frontend-only commit允许跳过 DB；是否跳过 Edge可由安全的 changed-files gate 决定，但不能让旧 Edge 与新前端不兼容。
- 同一个 commit 不允许 DB workflow 和 Edge workflow 同时各自 deploy 全 Edge。
- workflow_dispatch 只能发布显式 SHA / ref，不能 checkout floating `main`。
- migration detection 不得依赖日期前缀（11/25、11/26、11/27 等）。
- 保留现有 `veyr-remote-release.sh` 的 migration allowlist / dry-run / receipt 安全闸门，不要为了“简化”拆掉。
- 旧 workflow 可以改成 validate-only / manual emergency，避免继续存在多个自动 production owner。

## Revision 可观测性

至少让改进室/运行台能读到：

- frontend revision SHA
- Edge revision SHA 或可验证 deployment revision
- DB migration head
- 是否 matched / stale

发生版本错位时必须直接显示，不再靠用户猜。

---

# B. Provider transport 正式建模

现状：`llm_providers + enabled_models` 已经是 canonical。保持它们，不新造 Provider 系统。

给 `llm_providers` 增加显式 transport/protocol 元数据。建议枚举：

- `auto`
- `openai_chat`
- `openai_responses`
- `anthropic_messages`
- `gemini_generate_content`

要求：

- Provider 身份和 wire protocol 分离。
- 显示名/中文名不能参与协议猜测。
- 未知中转商默认可走 `auto`，保持宽松兼容。
- 用户填写完整 endpoint 时可明确锁定协议。
- 模型 ID 对未知/custom gateway 原样透传；只有已知 native provider 才做明确 normalization。
- 继续以 `enabled_models.capabilities/context_length/metadata` 为统一模型能力来源。

---

# C. 拆出独立 Chat Provider adapters

不要继续把 vendor 特判堆在 `openrouter-chat/index.ts`。

建议目录：

```
supabase/functions/_shared/provider-adapters/
  types.ts
  openai-chat.ts
  openai-responses.ts
  anthropic-messages.ts
  gemini-generate-content.ts
  index.ts
```

内部先统一成 Veyr canonical message/tool representation，再由 adapter 转换。

每个 adapter 必须完整覆盖：

- endpoint
- auth headers
- system/user/assistant/tool messages
- multimodal image input
- tools declarations
- tool choice
- tool calls
- tool results
- non-stream response
- streaming response
- usage
- finish reason
- reasoning/thinking（供应商支持时）

然后让以下两条链复用同一 adapter，不允许继续双实现漂移：

- `openrouter-chat/index.ts`
- `_shared/llm-provider.ts`（Memory / Letter / Wechat 等）

## 参考仓库

优先借结构和协议转换，不整仓复制：

1. `sschepis/llm-wrapper`
   - TypeScript
   - OpenAI / Anthropic / Gemini / Vertex / OpenRouter providers
   - 最适合作主要结构参考
2. `vercel/ai`
   - 用作协议边角校对：multimodal / tools / streaming / reasoning
3. `LibreChat-AI/LibreChat`
   - 重点参考 Provider identity 与 transport 分离
4. `Oaklight/llm-rosetta`
   - 重点参考 canonical IR ↔ vendor protocol 的架构，不需要照搬语言/项目

遵守对应许可证要求。

---

# D. Model Catalog adapters

当前 `openrouter-models` 对所有 Provider 固定：

- `base + /models`
- `Authorization: Bearer`

这对原生 Anthropic/Gemini 不成立。

拆：

- OpenAI-compatible models
- Anthropic native models
- Gemini native models
- manual-only fallback

要求：

- 读不到 catalog 时明确返回“目录不可读取，可手填模型 ID”。
- 不能把 catalog failure 当成 Provider 完全不可用。
- 保存 Vision/Image/Embedding role 时可以使用手填 ID。

---

# E. Vision

Vision 应复用 Chat transport 的 multimodal converter。

要求：

- 独立 Vision role 仍由 `veyr_model_role_settings` 指定 Provider + model。
- catalog 明确报告 vision 时自动标记 capability。
- catalog 信息缺失时允许用户手动声明。
- catalog 明确“不支持”时不能静默强制 `vision=true`。
- 保留现有“Vision prepass → hidden observation → 最终 Chat 模型回答”的设计。
- 保留当前 `vision_diagnostic`，扩展到显示 transport/adaptor 名称。
- current-turn image asset 必须保持私有，运行时临时签名。
- 不把 signed URL 存入 message。

---

# F. Embedding

现有 canonical Provider 系统继续复用。

至少支持：

- OpenAI-compatible `/embeddings`
- Gemini native embedding（如果 transport 为 Gemini）
- unsupported 时明确降级

必须保持：

- Embedding 失败 → FTS 仍可用
- 任务可暂停/续建/重建
- 不因 Provider adapter 失败破坏全文检索

---

# G. Image generation / image edit

不要假设 Chat Provider 协议等于 Image API 协议。

以 operation capability 区分：

- `image_generation`
- `image_edit`
- `image_reference`

建议 adapters：

- OpenRouter unified images
- OpenAI-compatible images
- Gemini image
- 后续 provider-specific

要求：

- 参考图能力单独判断；没有 edit/reference 支持时给出明确诊断。
- stable asset 生命周期、parent_asset_ids、图库、branch-aware 上一张图机制保持现状。
- 不重写 V7.7 资产系统。
- 当前 `veyr_chat_latest_image_asset` 已确认：tip 为空时使用 session.current_message_id，并沿 parent 链查当前 branch，别破坏。

---

# H. TTS 成本控制 / 声音选择

当前 ElevenLabs TTS 仍存在模型固定、声音依赖环境变量的问题；日常高频朗读需要优先控制成本。

要求：

- TTS 模型必须可选，不再把 `eleven_multilingual_v2` 作为所有入口的固定模型。
- 日常默认优先使用账号实际支持的低成本 Flash / Turbo 类模型；高质量 multilingual 模型保留为手动切换。
- 当前首选声音候选为 **Vellum Hush**，但不得把产品永久绑定到单一 voice ID。
- 设置页 / Provider UI 提供已保存声音切换，并允许后续替换默认声音。
- 增加短固定文本试听，用于比较“声音 × 模型”，避免为了试听整段长回复反复消耗额度。
- 前端明确显示实际使用的 TTS Provider / model；发生 fallback 时显示真实结果，不静默暗换。
- 保留显式点击播放，不默认自动合成长回复。
- 普通 Chat 与其他共用 TTS 后端的界面默认复用同一选择；只有明确配置的 surface override 才例外。
- 模型不可用、额度不足或上游拒绝时优雅失败，不影响正文聊天。

# I. CI / 自动静态验收

必须让机器尽可能替用户测试：

1. TypeScript + ESLint
2. Node regression tests
3. 自动枚举全部 Edge Function entrypoint 做 Deno import smoke
4. Chat adapter fixtures：
   - OpenAI Chat
   - Responses
   - Anthropic Messages
   - Gemini GenerateContent
5. image input fixtures
6. tool call + tool result fixtures
7. streaming fixtures
8. reasoning/thinking fixtures
9. model catalog fixtures
10. unknown custom gateway model ID preservation
11. image generation adapter fixtures
12. migration allowlist drift
13. workflow release SHA invariants
14. database.types drift（能安全查询生产 schema 时执行）

任何一个关键检查失败都不能继续 production deploy。

---

# J. 明确禁止

- 禁止重构整个 App。
- 禁止更换 `llm_providers + enabled_models` canonical Provider 架构。
- 禁止重新造 Embedding/Vision/Image 各自独立的 Provider 表。
- 禁止重写 V7.7 chat asset / image asset 生命周期。
- 禁止改首页结构、路由、三页网格、Widget、Phone/Game mode。
- 禁止为了协议兼容恢复“按 Provider 名称/模型名称猜一切”的做法。
- 禁止在 PR 阶段部署生产。
- 禁止直接修改 main。
- 禁止把已有降级路径删掉：Embedding→FTS、Vision failure→普通 Chat、单 MCP failure 不拖垮整个 Chat。

---

# K. 完成定义

Work 完成后必须给出：

1. 修改文件清单
2. migration 清单
3. adapter 支持矩阵
4. 自动测试结果
5. 仍需用户肉测的最小清单
6. 生产发布顺序
7. 明确确认没有部署 production

在 PR 全绿前，不要求用户开始前端识图/生图测试。
