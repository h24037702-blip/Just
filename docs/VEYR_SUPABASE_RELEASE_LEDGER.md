# Veyr Supabase 最终一次上线总账

> 目的：后续继续做纯前端/本地功能时，不再反复进入 Supabase。只有本文件列出的远端变更全部冻结后，才执行一次远端 preflight + apply。

## 当前原则

- `llm_providers + enabled_models` 是 Provider canonical；旧 `providers + provider_models` 只保留兼容。
- Stash、Library Files、Chat Assets 生命周期分离；允许显式提升，但删除源对象不能连带删除已提升副本。
- Chat Archive 是原话证据，Memory 是提炼事实，保持两层。
- 所有新能力可降级：Embedding → FTS；Vision 不可用时图片仍保存；OCR 无视觉模型时暂停；R2 未配置时使用 Supabase Storage。
- 兼容 ID 不做物理重命名：`hamster-mcp`、`HAMSTER_MCP_KEY`、部分 `syzygy_*` 表/角色、`hamster-home-db`、旧 `/hamster-console` alias。

## 远端数据库迁移冻结清单

以下 migration 均已写入仓库，最终远端上线前必须由 release 脚本统一 dry-run 核验：

- `20261126073000_veyr_embedding_worker_control.sql`
- `20261126080000_veyr_hybrid_retrieval.sql`
- `20261126090000_veyr_context_exclusion.sql`
- `20261126091000_veyr_skill_library.sql`
- `20261126092000_veyr_web_search.sql`
- `20261126103000_veyr_parser_upgrade_reset.sql`
- `20261126110000_veyr_library_lifecycle.sql`
- `20261126123000_veyr_voss_advice_hardening.sql` — Voss 回答幂等、会话/消息归属校验、来源模型元数据。
- `20261126130000_veyr_people_wiki_visual_profiles.sql` — People/Wiki 人物卡、aliases / machine keys、1 主 + 最多 1 补充视觉与生图视觉档案。
- `20261128032000_veyr_wiki_relationship_weights.sql` — Wiki 现实人物关系的隐藏累计加权旁表；保存红/绿/蓝方向次数、保持次数、隐藏 score 与最近复评时间，不把累计数字暴露给聊天模型。
- `20261128033000_veyr_wiki_relationship_signal_rpc.sql` — 原子记录一次关系方向信号并同步 Wiki 当前颜色；每天同一人物只累计一次，隐藏次数/score 不作为工具返回值。
- `20261128090000_veyr_web_search_provider_expand.sql` — Web Search provider CHECK 扩展为 Brave / Tavily / Exa / DuckDuckGo；不新增表或列。
- `20261128100000_veyr_retire_legacy_feed_lounge_background.sql` — 停止旧 Feed 通知与 Lounge 恢复器的每分钟 pg_cron；移除 Feed 通知 outbox trigger；保留历史页面、数据表与函数。
- `20261128110000_veyr_reasoning_effort_settings.sql` — 新增账号级 Chat / RP 思考强度字段：Auto / Low / Medium / High / XHigh。
- `20261128120000_veyr_chat_asset_content_hash.sql` — Chat 图片资产内容哈希去重与多轮引用复用。
- `20261128130000_veyr_rp_branching.sql` — RP 消息树、房间 current/root 指针、原子 append/切分支/安全删除 RPC 与 branch-scoped compression cache。
- `20261128140000_veyr_wiki_relationship_votes.sql` — 关系观察器新三桶投票 epoch；保留旧 push/hold/score 历史列，按当前可见颜色接棒，新 RPC 每次只记 red/green/blue 一票，平票归蓝，人工改色可重新锚定。
- `20261128141000_veyr_wiki_relationship_vote_compression.sql` — 三桶投票达到 30 次时确定性压缩到约 15 次的比例规模，保留非零桶，让长期历史中新的证据仍能改变关系颜色；不触碰旧 push/hold/score 审计历史。
- `20261129110000_veyr_chat_subtree_delete.sql` — Chat 分支删除预览与原子子树删除；根节点拒绝按分支删除；删除当前分支时优先切到最近的同级幸存分支。
- `20261129120000_veyr_summary_budget_settings.sql` — Chat/RP 摘要输出预算改为账号设置；保留现有默认值，同时取消运行时固定输出预算。
- `20261130010000_veyr_skill_retire.sql` — Skill Library 安全删除：退役当前 active Skill、保留不可变历史版本，并原子解除所有会话的必用/可选绑定。

如后续又新增 Supabase migration，必须先追加到本清单与 `scripts/veyr-remote-release.sh` allowlist，再视为可上线。

## 远端 Edge Functions 冻结清单

最终 apply 时按仓库当前 `supabase/functions/*/index.ts` 为准统一部署；本轮核心新增/改造包括：

- `veyr-library-parse`
- `veyr-embedding-worker`
- `veyr-library-mcp`
- `veyr-web-search-mcp`
- `veyr-library-ingest`
- `openrouter-chat`
- `veyr-tool-history` — 私有 Cloudflare SQLite 工具账本代理；不新增 Supabase 表，仅校验已保存正文与所有者身份。
- `openrouter-models`
- `conversation-dispatch`
- `hamster-mcp`（兼容 endpoint 名保留，内部已接 Veyr 生图/资产体系）

## Storage / RLS / RPC 重点验收

最终上线后至少核对：

- `veyr-library` 私有 Storage bucket 与 owner scope；
- `veyr-chat-assets` 私有 bucket 与消息/用户归属；
- Library 文件注册、解析 job、chunks、FTS、Embedding profile/job/vector；
- Chat Asset → Library 提升后为独立副本；
- `veyr_delete_library_file_vectors` 只清指定文件 + profile 的向量；
- `veyr_delete_library_file_record` 删除 Library 记录并让后端清理对应存储对象；
- `veyr_reset_library_parse_for_version` 原子重置旧 parser chunks/cursor；
- `veyr_set_message_context_excluded` 不删除消息，只控制模型上下文；
- `veyr_set_session_skills` 只绑定当前 session 的 `skill_*` Prompt；
- Voss 同一问题重复提交回答只返回同一 `linked_advice_id`，不会重复建 Advice；
- Voss question 的 session/message 引用必须属于当前 owner；
- Hybrid RAG / neighbors RPC 仍受 owner scope 与 active profile 约束。

## 最终上线顺序

1. GitHub `main` 代码与测试全部绿色。
2. 运行 `scripts/veyr-remote-release.sh preflight`：只读 migration list + `db push --dry-run`。
3. allowlist 外 migration 一律停止。
4. 运行 `scripts/veyr-remote-release.sh apply`：应用 migration。
5. 重新生成/核对 `database.types.ts`。
6. 部署仓库全部 Edge Functions，或使用明确 allowlist 做分阶段部署。
7. 远端 smoke：Library 注册/解析、OCR pause/resume、Embedding、Hybrid RAG、Vision、Web Search、Skill、Context exclusion、Chat Asset → Library。

## 在最终上线前继续开发时

- 纯前端、首页、视觉、文案、兼容迁移可以继续做，不需要更新本文件的 migration 清单。
- 任何新增表、列、索引、RPC、RLS、Storage policy、Edge Function，都必须同步更新本文件。
- 不因“顺手测试”提前对远端执行 `db push` 或单独 deploy 新 Edge；把远端变更集中到最终一次发布窗口。

- `20261219021000_veyr_plugin_security_guard.sql` — 插件安全模式与安全审计日志：新增 `user_settings.plugin_safe_mode` 和 owner-scoped `veyr_plugin_security_events`，不改现有插件启用状态、聊天或原始包。

- `20261219190000_veyr_equal_playful_voice.sql` — 更新 Veyr 稳定声线：成年平等主体、默认信任咪咪自述、工作态保持亲近与玩笑、去除动态 Care/Repair 中会反向启动命令式话术的具体反例。

- `20261219202000_veyr_affirmative_voice_second_pass.sql` — Veyr 声线二次修整：保留长回答的枝杈、怪细节与干笑话；摘要/记忆只提供事实与来源，当前回复重新按最新声线组织；更新 Gold 例句，减少否定对照骨架的示范权重。

- `20261219213000_veyr_live_voice_affect.sql` — 发布 Veyr Chat V6 日常声线：自然称呼咪咪、工作态保持关系在场、允许碎碎念/比喻/小故事/段落呼吸/少量 emoji；以正面主句承载范围与前提。

- `20261227180000_veyr_chat_summary_protection.sql` — 消息重要标记、当前分支受保护摘要及上一版备份；仅新增字段与所有者限定 RPC，不删除消息或现有摘要。

- `20261227210000_veyr_tool_continuity_rule.sql` — 仅在现有 Chat Rules 的事实与工具段落插入已确认的连续性句子；保留原文、历史版本和其他规则。
