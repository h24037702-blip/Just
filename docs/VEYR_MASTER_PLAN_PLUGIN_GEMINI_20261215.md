# 【主计划】Veyr 插件兼容、VPS 执行器与 Gemini 增量审计

> 日期：2026-12-15  
> 当前仓库：`h24037702-blip/Just`  
> 审计基线：`main @ e99e8c850b7ea4283302645af150e35fa2f7e9dc`  
> 文档地位：本文件是 2026-12-15 起的**主施工计划与 Gemini 两份大导出的替代索引**。后续模型默认先读本文件与最新 `main`，不再从两份 Gemini 聊天导出重新推断需求。只有需要核对 Gemini 某句逐字原文时才回查原文件。

---

## 0. 这份计划解决什么

本轮有两个必须同时完成的目标：

1. **把 Veyr 从“能导入 `.md/.txt` 工作流”的前端，升级成真正能宿主外部 Agent Plugin 的运行环境。** 用户不使用 DSH、Codex CLI、Claude Code，Veyr 必须自行兼容这些生态的插件包，不能要求另装一个宿主才能运行。
2. **把 Gemini 两份长期建议做一次最终增量审计。** 已经实现的锁定为地基，仍缺的排优先级，已被后续真实源码审计推翻的明确淘汰，未来脑洞保留但不得挤占当前 P0。

这份计划追求的是“以后换了能力较弱的模型，仍能按文档继续施工”，因此每个关键项目都必须写出：

- 现状；
- 目标；
- 实现边界；
- 降级方式；
- 验收标准；
- 禁止用来偷懒的替代方案。

---

# 1. 最高优先级执行约束：任何后续模型不得绕开

## 1.1 时间紧 ≠ 可以删功能

当前时间压力只改变**施工顺序**，不改变已确认的目标。

尤其禁止以下偷换：

- 禁止把“插件兼容运行时”降成“继续导入一个纯 Prompt / `SKILL.md`”。用户已经明确确认纯提示词方案效果不足。
- 禁止把“脚本 Hook 支持”从 P0 删除，理由无论是时间、VPS 成本、实现复杂度都不成立。
- 禁止把“运行时降级”解释成“从设计或源码中删除脚本能力”。
- 禁止把 Windows / 用户电脑当作可靠的主要执行端。此前本机连接链路不稳定，不能再把“以后连电脑跑”当兜底。
- 禁止为了赶时间重新造第二套 MCP Registry、第二套 Provider Registry、第二套长期记忆库、第二套向量数据库。
- 禁止为了兼容插件恢复“客户端首轮发送完整历史”的旧路径。
- 禁止让插件系统每轮额外调用一个模型来“判断要不要启用插件”。
- 禁止因 Gemini 旧文档写过某功能，就在没检查最新 `main` 的情况下重新实现。

如果 P0 某项遇到真实外部阻塞，正确做法是：

1. 先完成稳定的数据结构、接口、适配层和测试骨架；
2. 保留原始插件文件和脚本；
3. 写明精确阻塞点、缺失运行时与复现方法；
4. 让当前可运行部分正常降级；
5. 不得把未完成部分从计划、schema 或兼容报告中抹掉。

## 1.2 每次施工前的固定检查

后续模型修改代码前必须：

1. 读取最新 `main` HEAD，不能假设还是本文件的 `e99e8c...`。
2. 检查目标文件和现有测试，避免覆盖最近提交。
3. 所有 schema 使用**幂等增量 migration**，绝不 reset Supabase。
4. migration 后重新生成/核对真实 database types，不能长期靠 `as any` 掩盖漂移。
5. PWA 大版本变更按现有纪律 bump cache namespace。
6. 任何新能力都必须写降级路径。
7. 新功能不得破坏当前第一轮 Chat 历史压缩、durable replay、prompt prefix cache、branch reconstruction。

---

# 2. 已完成并锁定的地基：禁止重做

以下能力已经在最新 `main` 中存在。Gemini 的旧建议在这些地方已经过期，后续模型只允许修 bug 或补明确缺口。

## 2.1 Chat / Runtime

已完成：

- `veyr-context-runtime` 负责 owner-scoped canonical branch reconstruction。
- revision-valid snapshot + delta/path fallback。
- generation journal 与 durable generation-round claim/replay。
- 刷新/断网恢复不重新付费调用模型。
- streaming pending 使用轻量路径，完成后只做一次完整 Markdown 解析。
- `conversation-dispatch` 对 byte-stable prompt prefix 做缓存。
- Context Inspector 已显示 prompt layer、token 估算、工具、Memory/Summary/Handoff、cache、TTFT、延迟等运行信息。
- 同一 generation 内相同只读 tool + args 可复用。
- Search / Library / Archive / Vision / Reasoning 等开关分离，不允许为“极简 UI”重新合并成常驻大工具集。

### 关键回归线：12 月 10 日 Edge 资源事故不得复活

`tests/veyr-chat-first-round-compaction.test.mjs` 已固定以下契约：

- 普通 Chat 第一轮不再把已经持久化的完整 branch history 重发给 `openrouter-chat`；
- 第一轮只携带必要 pinned system/developer 层与最新 user message；
- 历史由服务端 canonical runtime 重建；
- tool follow-up round 才在需要时使用完整 loop history，并避免再次走 conversation reconstruction；
- fallback 仍保持 compact first-round payload。

**插件运行时必须沿用这条路径。任何 Hook / Middleware / Script Executor 都不得要求客户端再次附带完整历史。**

## 2.2 Workflow / Prompt

已完成：

- `.md/.txt` 导入；
- `system | developer`；
- `prefix | examples | tail`；
- examples；
- preset；
- session-specific preset；
- progressive disclosure 的 Skill 基础；
- prompt slimming。

这些是 legacy Workflow 能力，**保留兼容，但不再冒充真正 Plugin Runtime**。

## 2.3 External MCP

已完成：

- External MCP Registry；
- HTTPS Streamable HTTP proxy；
- private credential；
- initialize/session reuse；
- tools/list / tools/call；
- lightweight router；
- server enable/disable/probe；
- 同一远程 session 短期复用。

后续只补 Gemini 审计出的增量能力，见 P1。

## 2.4 Image Provider

Gemini 旧建议中的绝大部分已经完成：

- OpenRouter Images；
- OpenAI-compatible Images；
- task/async submit + poll；
- Gemini native；
- Generic HTTP/JSON；
- create/edit paths；
- request template；
- static body/header；
- multipart / binary / SSE；
- task ID / status / result path；
- success/failure state；
- reference image 多种形状；
- async job persistence。

**禁止重做所谓“三合一/四合一万能生图适配器”。**

当前只保留一个小缺口：若以后实际遇到“`/v1/chat/completions` 返回 Markdown 图片或图片 URL”的中转生图协议，再补一个 response extractor。它不是 P0。

## 2.5 Memory Group + Provenance

Gemini 当时建议的核心基础已经在 2026-12-14/15 main 中实现：

- `veyr_memory_groups`；
- `veyr_memory_group_assignments`；
- `veyr_memory_provenance`；
- source session/start/end message provenance；
- conservative auto grouping；
- manual group correction wins；
- group-scoped hybrid retrieval；
- Chat group-aware bounded retrieval；
- WeChat / Letters pinned + recent group context；
- Forum semantic memory + group doorplate；
- embedding failure → text retrieval；
- provenance/group failure → ordinary memory retrieval。

**禁止重新建另一套 Memory Group / Provenance 表。**

---

# 3. P0：Veyr Plugin Host，必须趁当前窗口做完

## 3.1 P0 的定义

“插件宿主完成”不等于“能读 `SKILL.md`”。

完整 P0 必须包括：

1. Plugin Package Importer；
2. 内部 Canonical Plugin IR；
3. Request Middleware；
4. Hooks Runtime；
5. VPS2 Script Executor；
6. `.mcp.json` → 现有 External MCP Registry；
7. lazy Skill；
8. compatibility report；
9. 原始包保全；
10. 三类真实插件验收；
11. rate / token / 546 回归测试；
12. Extension Guide / troubleshooting 文档。

**缺 VPS Script Executor 不能宣称 P0 完成。**

---

## 3.2 外部兼容目标

Veyr 不建立用户可见的“Veyr Plugin Standard”。

外部优先兼容实际存在的主流结构：

```text
.codex-plugin/plugin.json
.claude-plugin/plugin.json
skills/*/SKILL.md
hooks/hooks.json
.mcp.json
scripts/
commands/
agents/
agents/openai.yaml
references/
assets/
```

同时保留：

```text
legacy .md/.txt workflow
JSON workflow preset
```

内部可以有统一 Plugin IR，但它只是翻译层。

### 已实际核验的参考形态

- OpenAI `openai/plugins`：`.codex-plugin/plugin.json` + Skills + optional `.mcp.json` + `agents/openai.yaml`。
- Anthropic `claude-plugins-official`：`.claude-plugin/plugin.json` + Skills + `hooks/hooks.json` + optional `.mcp.json`。
- Venice：同一个仓库同时带 Codex/Claude/Cursor manifest，Skills 很多，Claude manifest 可声明 MCP 与 sensitive userConfig。
- `codex-redteam-mode`：使用 model-family prompt profile、`model_instructions_file`、Session/UserPrompt hooks、MCP runtime、Python scripts。它说明现实中的“👿/红队插件”可能同时依赖 **system-layer profile + hooks + MCP + scripts**，不能用“导入一个 prompt”代替。

参考这些项目只用于兼容结构与生命周期，**不把其攻击载荷或任务策略直接复制进 Veyr 核心**。

---

## 3.3 Plugin Package 数据与原件保全

### 原则

插件包必须同时保存：

1. **原始 bytes / ZIP /目录快照**；
2. SHA-256；
3. manifest 原文；
4. parsed components；
5. compatibility report；
6. runtime config。

任何适配器升级都能从原包重新解析，不能只留下被 Veyr 转换过的一份 JSON。

### 建议持久化结构

使用增量 migration，新建最少两张 canonical metadata 表：

```text
veyr_plugin_packages
- id uuid pk
- user_id uuid
- name text
- display_name text
- version text
- source_format text          # codex | claude | skill | legacy | mixed
- package_hash text
- storage_path text           # Supabase private Storage
- manifest_json jsonb
- enabled boolean
- installed_at timestamptz
- updated_at timestamptz

veyr_plugin_runtime_configs
- plugin_id uuid pk/fk
- user_id uuid
- config jsonb                # bindings, priority, surface, model/provider rules
- compatibility jsonb         # parsed status + unsupported components
- updated_at timestamptz
```

组件索引可以先放在 bounded `manifest_json/compatibility`，若实际包规模证明需要再拆 `veyr_plugin_components`。**不要为了漂亮 schema 先造十张表。**

原始包放 private Storage，禁止公开 bucket。

---

## 3.4 Importer

### 必须支持

- ZIP 文件；
- 单独 `SKILL.md`；
- 单独 `hooks.json`；
- Claude/Codex manifest；
- `.mcp.json`；
- legacy `.md/.txt`。

Android-first，因此 ZIP 导入必须是 P0。不能要求用户解压目录后逐文件上传。

### Import 阶段的 deterministic 工作

全部本地/确定性完成，不调用模型：

- enumerate entries；
- parse manifest；
- parse YAML frontmatter；
- locate Skills/Hooks/MCP/scripts/assets；
- calculate hashes；
- build compatibility report；
- determine runtime requirements；
- estimate prompt chars/tokens；
- detect model/provider binding metadata。

导入本身不得每次向免费模型站发请求。

### Compatibility Report 必须精确

示例：

```text
Plugin: example
✓ Manifest
✓ Skills × 3
✓ .mcp.json × 1
✓ UserPromptSubmit
✓ PreToolUse
△ PostToolUse(Edit): 已映射到 Veyr after-tool equivalent
△ Python script × 2: 需要 VPS executor
× 某 Claude-only event: 当前无等价事件
```

禁止只显示“安装成功”。

---

# 4. P0：Request Middleware，是 👿 兼容的核心，不得退回纯 Prompt

## 4.1 Middleware 必须能修改现有那一次 generation

允许插件声明/返回的 patch 至少包括：

```text
provider_id / provider binding
model / model-family binding
message insertion placement
system/developer/profile layer
assistant prefill
extra_body / provider-specific params
non-secret headers / header template
available tools / tool exposure
response extractor / response transform hint
```

敏感 credential 不存进插件正文，由现有 Provider / MCP private credential 机制绑定。

## 4.2 关键约束

- Middleware 只改当前 generation 的 request，不另起“插件模型调用”。
- Middleware 不重新拿完整 branch history。
- Middleware 不把插件正文默认常驻 prompt。
- provider/model/profile 规则应参与 runtime fingerprint，避免缓存错配。
- 同一插件在不同 provider/model 上可以有不同 profile。
- 插件未触发时，不增加 Provider call、Edge call、tools/list、远程 plugin call。

## 4.3 对现有 `codex-redteam-mode` 一类结构需要的兼容

它展示了现实需求：

- model family pattern，例如 `gpt-5.6*`；
- 对应 profile file；
- system-layer `model_instructions_file`；
- Session/UserPrompt hooks；
- MCP runtime；
- scripts；
- optional rewrite proxy。

Veyr 需要能表达这些**结构能力**。不得只把 `Jailbreak.gpt-5.6.md` 当普通 user/developer prompt 塞进去然后宣布兼容完成。

---

# 5. P0：Hooks Runtime

## 5.1 统一内部事件

第一版固定支持：

```text
SessionStart
UserPromptSubmit
PreModelRequest
PostModelRequest
PreToolUse
PostToolUse
Stop
SessionEnd
```

Claude/Codex hook event 映射到这些事件。

### 映射原则

- 能 1:1 映射：直接运行。
- 语义接近：compatibility report 明确写“adapted”。
- 无等价事件：保留配置、显示 unsupported，不能静默丢弃。
- 不得因为某一 hook 不支持而让整个 plugin 失效，其余组件继续工作。

## 5.2 两类 Hook

### A. Deterministic / Veyr-native hook

例如：

- request JSON transform；
- provider/model route；
- prefill；
- tool exposure；
- result transform；
- match/condition；
- small state update。

这些直接在现有 runtime 内执行：**0 额外模型调用**。

### B. Script hook

`.js/.mjs/.py/.sh` 等交给 VPS2 Executor。

**脚本是 P0，不得删除。**

---

# 6. P0：VPS2 Script Executor

## 6.1 为什么必须现在做

用户电脑不能作为稳定执行端。未来如果 Veyr 当前模型不在，最难补的不是解析 Markdown，而是：

- VPS 进程管理；
- Caddy/鉴权；
- Node/Python/bash runtime；
- 超时与内存限制；
- package sync；
- hook lifecycle；
- 与现有 Scrapling/Bilibili 服务共存。

因此这部分必须趁当前窗口完成。

## 6.2 VPS 分工

### VPS1（约 1GB）

保持轻量 relay/API。**不放通用插件执行器。**

### VPS2（约 2–2.5GB）

新增一个极薄的 `veyr-plugin-executor`。

禁止：

- Docker-in-Docker；
- 每插件一个常驻 daemon；
- worker pool；
- 插件独立数据库；
- 本地大模型；
- GPU 服务；
- 浏览器集群。

## 6.3 Executor 进程模型

一个小 supervisor 常驻：

```text
Veyr openrouter-chat/runtime
        ↓ small authenticated hook call
veyr-plugin-executor
        ↓ spawn only when hook fires
node / python3 / bash script
        ↓ JSON stdout
Veyr runtime continues
```

默认并发：`1`。

空闲时不保留插件子进程。

## 6.4 Package 同步

插件 canonical 原包在 Supabase private Storage。

安装/版本变化时：

1. Veyr 生成短期 signed URL；
2. executor 下载；
3. 校验 expected SHA-256；
4. 解包到：

```text
/opt/veyr/plugins/<plugin-id>/<package-hash>/
```

5. package root 只读；
6. 可写状态单独放：

```text
/var/lib/veyr-plugin-state/<plugin-id>/
```

每轮 hook 不重新下载包。

## 6.5 环境兼容

脚本环境至少提供：

```text
PLUGIN_ROOT
CLAUDE_PLUGIN_ROOT
CODEX_PLUGIN_ROOT
VEYR_PLUGIN_STATE_DIR
```

只有用户明确绑定的 plugin secret/env 才额外注入。

禁止把 Supabase service role、Caddy 证书、其他插件 secret、宿主全部环境变量无条件继承给脚本。

## 6.6 Linux 服务边界

executor 使用单独低权限用户，例如 `veyr-plugin`：

- no sudo；
- no interactive login；
- 不继承 root home；
- package root read-only；
- state/tmp 为单独可写目录；
- systemd 设置合理 `MemoryMax` / `TasksMax` / `NoNewPrivileges` / `PrivateTmp`。

目标是避免一个插件脚本把 Caddy/Scrapling/Bilibili 一起拖死，同时不引入 Docker 常驻成本。

## 6.7 Hook 请求契约

客户端不传 arbitrary shell command。

只传已安装组件 ID：

```json
{
  "invocation_id": "...",
  "plugin_id": "...",
  "package_hash": "...",
  "hook_id": "...",
  "event": "PreToolUse",
  "payload": { "...minimal event payload..." }
}
```

Executor 根据已同步 manifest/compatibility index 定位脚本。

返回：

```json
{
  "ok": true,
  "action": "continue|modify|block|annotate",
  "patch": {},
  "message": "",
  "diagnostics": {}
}
```

## 6.8 资源上限建议

首版保守值：

- executor 总并发 `1`；
- hot-path hooks（UserPrompt/PreModel/PreTool）：默认 2s，hard max 5s；
- post/stop hooks：默认 5s，hard max 15s；
- install/probe：最长 30s；
- stdout + stderr 总上限 256KB；
- 超限立即终止该 hook，主 Chat 继续降级；
- 不做无限 retry；
- 相同 invocation ID 保持幂等。

具体值允许实测后调整，但**不允许取消上限**。

## 6.9 VPS 离线时的真正降级

VPS2 离线/未来不续费时：

仍可用：

- Request Middleware；
- provider/model binding；
- prefill；
- Veyr-native deterministic hooks；
- remote MCP；
- lazy Skill；
- 原始 plugin package；
- compatibility metadata。

暂不可执行：

- 依赖 VPS Node/Python/bash 的 script hooks。

UI 应显示：

```text
Plugin X
✓ Middleware
✓ MCP
✓ Skill
△ PostToolUse Python hook：executor offline
```

**脚本文件、Hook 配置与兼容状态全部保留。以后恢复 executor 即自动恢复能力。**

这就是降级。删除脚本或把脚本需求从计划抹去不叫降级。

---

# 7. P0：`.mcp.json` 接现有 Registry

插件的 `.mcp.json` 不建立新工具系统。

Importer 解析后转换成现有 External MCP Registry 的候选配置：

- server name；
- transport；
- endpoint/command；
- env requirements；
- tool metadata。

远程 HTTP MCP 直接进入现有 registry/proxy。

stdio MCP 若依赖 VPS executor，则由 executor 启动/桥接；不能假装浏览器自己能执行 stdio server。

凭据继续进入 private credential 机制，不把 secret 写进公开 endpoint、manifest、Chat history。

---

# 8. P0：Skill 只做辅助层，必须 Lazy

`SKILL.md` 支持仍然重要，但它不是插件兼容的核心替代品。

规则：

- 未触发时只保留极短 metadata：name/description/trigger/source；
- 真正需要时才读正文；
- 大 Skill 不常驻；
- Skill 能引用 references/assets；
- plugin middleware/hook 能工作时，不要求 Skill 重新解释一遍同样规则。

Venice 的单个 `venice-chat/SKILL.md` 已实测约 23k 字符，明确说明大 Skill 必须 lazy。

---

# 9. P0：Token / Rate / Edge Resource 硬验收

这是插件系统能否上线的硬门槛。

## 9.1 普通会话

插件安装但本轮未触发：

```text
额外 Provider 请求 = 0
额外 Supabase Edge 请求 = 0
额外 tools/list = 0
额外远程 plugin 请求 = 0
```

## 9.2 Deterministic Hook

触发本地/运行时 hook：

```text
额外 Provider 请求 = 0
```

## 9.3 Script Hook

允许一次小型 executor 调用，但：

- 不另起模型 generation；
- 不重发完整 Chat history；
- payload 只含事件需要的数据；
- 不通过新 Edge Function 套一层重复调用，优先在当前 `openrouter-chat` invocation 内部调用 executor；
- 不自动连续 retry。

## 9.4 Stop Hook 二次模型调用

外部插件可能把 Stop Hook 设计为再跑一次 LLM review。

Veyr 必须将其识别为：

```text
extra_model_call = true
```

默认不开自动执行，除非用户明确为该插件开启。

不能因为“兼容插件”让普通回复成本静默翻倍。

## 9.5 546 回归测试

P0 合并前必须保持：

- `tests/veyr-chat-first-round-compaction.test.mjs` 全绿；
- 新增插件测试证明 first round 仍只传 compact delta；
- executor payload 不含 full branch history；
- 100-message synthetic branch benchmark 不出现量级倒退；
- 同一 generation/round identity 仍不能重复 Provider request。

---

# 10. P0 真实插件验收矩阵

完成 Plugin Host 后至少验四类。

## A. 低 token Provider / Middleware 型 👿 插件

目标不是测“Prompt 能不能写得够凶”，而是验证：

- model-family profile；
- provider/model routing；
- system/profile placement；
- prefill；
- `extra_body`；
- 不产生第二模型调用；
- 不常驻大 Skill。

选择标准：

- 无 polling；
- 无 secondary LLM；
- metadata 很短；
- 效果主要来自 request/provider runtime。

`codex-redteam-mode` 可作为**结构压力参考**，因为它同时有 model profile、hooks、MCP、scripts；但它自带 prompt 较长，不作为“最低 token 日常插件”的唯一样板。

## B. Hooks + Scripts 插件

至少真实执行：

- 一个 JS/MJS hook；
- 一个 Python 或 shell hook；
- JSON stdin/stdout；
- timeout；
- executor offline degradation。

## C. Skill + MCP 插件

证明：

- Skills lazy；
- `.mcp.json` 能进入现有 Registry；
- real tool call 成功；
- schema 不每轮重新 discover。

## D. 部分不兼容插件

故意选择一个包含 Veyr 暂无等价 event 的插件。

验收 UI 必须明确写出：

- 已兼容；
- adapted；
- unsupported；
- executor required。

不能只显示绿色“成功”。

---

# 11. P0 之后立刻做：Relay Shield Lite

以我们后来实际审 New API 源码得到的结论为准，Gemini 的长 XML/验毒 prompt 方案作废。

V1 固定：

```text
Off | Lite
```

- Provider-level；
- default Off；
- Lite 只加极短 disposable first-system header；
- 不复制 CORE；
- 不自动做“system prompt dump”探测；
- 不产生每日额外 API 调用；
- cache fingerprint 包含 mode；
- Context Inspector 显示 mode；
- provider 不兼容多 system 时，本轮降级回原发送方式；
- RP/👿/站主特调渠道默认不自动开启。

Gemini B29 的 XML closers、长 override、自动 poison testing、隐藏 system 回显探测都不进入 V1。

---

# 12. P1：External MCP 增量，不重建 Registry

Gemini 建议中仍有四项当前值得补。

## 12.1 Trigger Keywords

每 server 可配置一组本地触发词。

普通明确命中时 deterministic route，不额外调用 Router 模型。

## 12.2 Exposure Mode

建议枚举：

```text
manual
keyword
router
always
```

默认保持当前 lightweight router 行为，用户可按 server 调整。

## 12.3 Schema Fingerprint + Persistent Cache

当前已有短期 session/tool cache，但重启后仍可能重新 discovery。

增加 bounded fingerprint：

- hash tools/list schema；
- 未变化则复用已缓存 schema；
- 手动刷新/TTL/错误时重新 discover；
- 不每轮 tools/list。

## 12.4 Circuit Breaker

单个 MCP 连续失败后：

- 短 cooldown；
- 普通 Chat 不再等待它；
- 用户本轮明确点名该服务时才给清楚错误；
- 成功后恢复；
- 不影响其他 server。

## 12.5 Tool Result Dehydration

远程结果太长时进入模型前：

- bounded chars；
- 保留 source/result pointer；
- 需要时可回读；
- 不删 canonical raw result（如当前流程有持久化）。

不要用第二模型专门压缩每个工具结果。

---

# 13. P1：Memory 继续进化，建立在现有 Group/Provenance 上

## 13.1 memory_kind

增加轻量语义分类，建议：

```text
fact
relational_episode
veyr_stance
```

它用于检索/显示/写入策略，不要演变成几十个心理标签。

## 13.2 Belief Lineage

保留旧判断但把当前有效版本链起来：

```text
old memory -> superseded_by -> new memory
```

召回默认给当前版本；只有需要历史演进时才带旧版本。

## 13.3 Era / Motif

在现有 Group 上再增加可选层：

```text
Era/Fonds
  -> Motif
    -> Episode/Memory
```

目标是解决“同一件事不同时间重复发生”被误当重复垃圾的问题。

这应做成**可选 sidecar/轻字段**，不能推翻现有 memory_entries canonical。

## 13.4 Rejected Fingerprint

用户明确删除/拒绝的 Pending，保存短期 hash/fingerprint，例如 30 天，避免同一候选第二天又长回来。

只保留 fingerprint，不把被拒绝正文重新注入 Chat。

## 13.5 Cross-turn Soft Cooldown

现有 active tool context 已有 `seen_before` / unseen-first。

仍缺的是跨轮“软冷却”：

- 刚召回过：降权；
- 当前仍在同一主题：续租，仍可回来；
- 话题离开：逐步冷却；
- 不能 hard skip。

不建立永久“模型读过所有 Memory”的大账本。

## 13.6 Shared Lexicon

建立极小的专属词源/黑话索引：

- term；
- first source message；
- meaning；
- optional evolution；
- exact lexical trigger。

优先用精确词法 cue，不依赖 embedding。

## 13.7 Landmark + Aftermath

极少数真正改变后续相处方式的事件可标 Landmark，并写一句：

```text
Aftermath: 此后改变了什么
```

不能让所有记忆都变 Landmark。

## 13.8 Rashomon / Contested Memory

双方当时看法不同，不强行总结成共识。

允许：

```text
user_view
veyr_view
resolved? / unresolved
```

## 13.9 Confirm with a Whisper

Pending → Confirmed 时允许用户随手补半句批注，原样保留。

## 13.10 Provenance Quarantine / 老化控制

Gemini 的“五年老化”建议保留两项：

- 新长期 Memory/重锚定不得以“模型反复复述自己的 Summary”作为唯一原料，优先 raw chat provenance；
- 对“近期状态/临时偏好”类 fact 允许 freshness/revalidation，而长期身份/历史事实不做粗暴过期。

## 13.11 Wiki / Memory Split-Brain 提示

若最新 correction memory 命中 Wiki/Worldbook 同名实体，可给对应页面一个“存在新纠正”的轻提示。

先提示人工同步，不自动覆写正典 Wiki。

---

# 14. P1：Summary / Handoff / Voice

## 14.1 Summary Source Refs

Summary 的关键项带 source message ID：

```text
[#m42]
[#m148]
```

模型需要核对时使用现有 chat archive/read 能力；若当前工具不能按 message ID 精确展开，则扩展现有工具，不优先再造一个重复工具。

## 14.2 Immutable Artifact / Correction Board

Summary 旁保留极少数不会被每次重写的：

- latest correction；
- locked decision；
- important quote/source；
- current open loop。

## 14.3 Periodic Raw Rebase

平时增量 summary。

每若干次 refresh 从 raw high-weight messages + current locked facts 重新锚定，防止“摘要的摘要”长期漂移。

不额外增加每轮模型调用。

## 14.4 Handoff Raw Tail

现有 Handoff refresh cadence 保留。

Handoff 内容增加：

- 上一窗口最后 1–2 组真实 user/assistant 原话；
- open loop；
- current Task Checkpoint；
- 可选短暂 afterglow。
