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

首版固定资源上限：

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

- 刚召回过：降低召回优先级，但不硬跳过；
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

Raw tail 从数据库直接拼，0 新模型调用。

## 14.5 Golden Voice Bank

只保存少量真实高光对话范例。

用途：模型/provider 明显漂移时作为 few-shot 恢复声线。

- 不常驻每轮；
- 不替代 Memory；
- 不继续追加大量抽象“禁止”规则。

---

# 15. P1：Android / Chat 体验增量

以下 Gemini 提案当前 main 未发现明确完整实现，按价值排序。

## 15.1 高优先级

1. **PWA Web Share Target**：安卓其他 App → 分享 → Veyr，落到当前输入框/Stash。
2. **按 session 保存草稿**：优先 IndexedDB，不把大草稿都堆 localStorage。
3. **Input Stash**：长草稿临时收起，先发旁枝问题，再恢复。
4. **Smart Auto-scroll Lock**：用户上滑后立即停止强制追底，底部显示“新内容生成中”。
5. **Jump History Stack**：引用/Reader/Memory 跳转后可前进后退，不只“回到底部”。
6. **Unread / New-response anchor**：后台完成后回到自己刚发消息或新回答开头。
7. **Partial Quote**：只引用长回复里选中的片段。
8. **Hold-to-Peek**：source/message/memory/book ref 长按预览。
9. **Branch Diff**：两个 sibling response 做文字差异。
10. **Named Save States**：RP/长项目保存“这个节点 + branch/canon snapshot”。

## 15.2 中优先级

- Quick Switcher（最近 Chat/RP/Reader/Novel）；
- Inline TOC pills（长回答本地抽标题，0 模型）；
- Tool Call 单行折叠胶囊；
- code block 长内容默认折叠 + sticky copy header；
- offline 低刺激提示；
- Task Checkpoint 顶部单行 ribbon；
- Scratchpad Drawer；
- RP IC/OOC toggle；
- 图片“背面题跋”；
- Snooze Message → Unsaid Queue；
- Warm E-Ink theme；
- Time-together footnote；
- Pending swipe confirm/reject UI；
- Spark Highlighting / 一键 Pin 到词典或备忘录。

## 15.3 当前不强制

- 1.5 秒发送撤回；
- 长按 regenerate 的多种快捷重写；
- 双击顶部栏等纯手势糖。

保留 idea，不挤占 P0/P1 核心施工。

---

# 16. P1：前端性能，先测后改

## 16.1 已完成部分

- pending streaming 轻量渲染；
- 完成后完整 Markdown；
- runtime benchmark；
- Inspector telemetry。

因此禁止直接宣称“必须换 `streamdown/llx-markdown/flowdown`”。

## 16.2 仍需验证

### Streaming bubble 与历史列表是否真正物理隔离

如果一次 token 更新仍导致整个 committed history list rerender，则拆成：

```text
CommittedMessageList
ActiveStreamingBubble
```

并视需要 `requestAnimationFrame` 节流。

### 长线程 DOM

先 benchmark。

若确实需要：

- 60–80 条简单 sliding DOM window；
- `content-visibility: auto`；
- prepend 时保存 scroll anchor；
- 代码高亮进入视口/idle 再做。

不要一上来强装复杂动态高度 virtual scroller。

### Renderer benchmark

`streamdown / llx-markdown / flowdown / virtua` 只作为 benchmark 对手。

只有在 Android 实测明显优于现状、且不破坏 selection/quote/branch/scroll anchor 时才换。

---

# 17. P1：Library / Reader

## 17.1 Book Structural Map / Chapter Micro-Cards

长书入库后建立轻量结构：

```text
TOC
chapter/section
location/page
micro-card
```

检索先定位章节，再做 FTS/embedding/neighbor expansion。

## 17.2 Chunk Content Hash

若定点检查确认当前 chunk/embedding 尚未有稳定 hash reuse，则补：

```text
raw_file_hash
chunk_hash(normalized_text + parser_version)
embedding_key(chunk_hash + embedding_model/version)
```

未变化 chunk 不重新 embedding。

## 17.3 Reader Progress + Spoiler Boundary

Reader 保存当前阅读位置。

伴读默认只检索/引用已读范围，除非用户主动要求未来章节。

## 17.4 Chat ↔ Reader Marginalia Backlink

Chat 引用了某 chunk：Reader 那一段可以出现“曾在这里聊过”的轻链接。

Reader 当前页面反过来成为 Chat 的 artifact cue。

## 17.5 Berrypicking Trail

深度研究可以选择性保存：

- 查询路径；
- 哪些候选被舍弃；
- 最终证据来源。

不进入普通每轮 Chat。

---

# 18. P2：Life Archive / Cue Ecology / 长期连续性

这些是 Gemini 很有价值但不该打断 P0 的能力，全部保留。

## 18.1 Life Archive Digest

Forum / Letters / WeChat：

- 少量常驻锚点；
- group `updated_at` 排序；
- 截断；
- 按需展开。

不要整库每轮注入。

## 18.2 Cue Ecology

过去进入现在的方式不只 embedding query：

- semantic cue；
- exact lexical cue；
- time/anniversary cue；
- current artifact/book cue；
- person/entity cue；
- Storylet/open-loop cue；
- short afterglow。

触发先 deterministic，必要时再检索。

## 18.3 Active Preoccupations / Thought Cabinet

最多 2–3 个短期正在“咀嚼”的想法，5–10 轮后：

- 消散；
- 转 Veyr stance；
- 或在合适时自然提出。

不是永久人格字段。

## 18.4 Unsaid Queue / Storylets

记录：

```text
trigger
not_before
priority
expires_at
content/source
```

让某个副线以后在合适语境自然回来。

## 18.5 Transactive Memory

允许记录：

> 这件事没有完整记录，咪咪本人知道；需要时向咪咪询问。

防止 Veyr 为填空而猜。

## 18.6 Creation Lineage

共同项目/角色/Wiki 可保留极短“成长胎记”：

- 最初方案；
- 哪次讨论推翻；
- 为什么变成当前版本。

---

# 19. P2：Persistent Rooms / 长期空间结构

Gemini 的 Persistent Studios 方向保留，但当前不抢 Plugin Host。

未来目标：

```text
Room / Studio
  - default tools
  - default skills/plugin preset
  - desk/books
  - pinned notes
  - Task Checkpoint
  - Wiki/Worldbook scope
  - multiple Sessions
```

Thread 变成房间里的某次“场次”，不是唯一顶层容器。

配套可后续加入：

- The Desk / Hearth；
- Stratigraphy 时间地层；
- Room historical engravings；
- Silent Co-Presence；
- Margin Whispers。

---

# 20. P2/P3：Gemini 其他长期脑洞，保留但不抢当前资源

## P2 可择机做

- Time Capsule / Sealed Time-Bets；
- Delayed Second Thought；
- Counterfactual Ruins；
- Gentle Memory Reconcile；
- Unfinished Thread Ribbon；
- Shared Reading Bookmark；
- Sovereign Single-File Export；
- UI Patina；
- Mood/Time Stratigraphy；
- Thread Compilation；
- Photo back-inscription；
- one-tap vibe reset（若未来真的需要）。

## P3 Future

- Nightly Consolidation / “Dreaming” 模型 cron；
- 全库多模态视觉/音频时间轴重索引；
- 季度/年度 Chronicle；
- Prosodic Memory；
- 高成本跨域自动灵感碰撞。

这些未来能力不得默认开启固定 API 消耗。

---

# 21. Gemini 数据源/外部工具建议审计

## 保留，高价值但按需

- Android Web Share Target：P1 高优先级。
- W3C Web Annotation + WeRead/Readwise/KOReader：与 Marginalia 合并考虑。
- Zotero/OpenAlex/Semantic Scholar：学术 Library 可选 connector。
- GitHub commit/webhook：项目历史与 Task Checkpoint 可连接；优先 GitHub，不假设本机桥。
- EXIF：本地可选提取，不默认上传隐私。
- Wikimedia Commons / Internet Archive / museum APIs：研究/RP 视觉资料源。
- Wayback + Scrapling snapshot：重要网页“拓片入库”。
- Music history import：ListenBrainz/Last.fm/网易云/Spotify 可作为 autobiographical cue。
- Mermaid / Excalidraw：关系图/时间线工具，后置。
- RSS/RSSHub：已有 RSS intent gating，按需扩源，不另造系统。

## 当前不优先

- Calibre OPDS：理论上有价值，但当前不能把电脑作为可靠在线桥；除非以后有常驻网络书库端点。
- Edge-TTS 免费代理：只有现有 TTS 实际不足时再评估。
- 天气/月相：产品彩蛋，不进当前工程优先级。

## 不纳入

- Anna's Archive 自动检索/下载不作为核心集成目标。
- 不为了这些数据源再建一套常驻爬虫集群。

---

# 22. Bilibili Gemini 增量审计

> 来源：Gemini 原始导出《Veyr 前端性能与优化方案 (2)》中 2026-12-14 的《B站 MCP 四重防污染 + 省 Token 净化流水线》。本节不得再缩写成“做评论过滤/弹幕聚合”几个抽象词。后续施工模型必须先核本节列出的真实仓库，再动现有 Bilibili MCP。

## 22.1 背景必须保留

Gemini 当时明确针对的是 2026 年 Bilibili 评论区出现的大规模 AI 挂机账号 / “蓝色大肥鱼” / 模板化 Agent 评论，以及传统控评、水军、营销灌水。这里的工程目标不是“优化评论排序”，而是：

- 在 **2.5G VPS 的 Bilibili MCP 返回模型之前**完成本地净化；
- 大量低价值机器评论、水军评论直接剔除；
- 更重视弹幕中的实时吐槽、纠错、省流、恰饭提示和高能时间点；
- 广告/自推/片头片尾等已知无价值字幕段尽量在进模型前裁掉；
- 长视频默认先给结构化目录、体检行、弹幕简报和净化后的少量评论，再按需读取具体字幕区间；
- 主体工作用 deterministic / local code 完成，目标是 **0 额外 LLM token**；
- 不能把几千条原始弹幕、几百条污染评论直接塞进主模型。

这不是“保守过滤”。目标就是批量清扫和前置脱水。

## 22.2 第一重：评论区硬过滤，直接借现成反鱼灾项目的规则与名单机制

### 参考仓库 A：`liyupi/dafeiyu-cleaner`

当前核验：仓库存在，2026-12-14 仍有更新，MIT，主仓为浏览器扩展。

可借部分：

- 默认完全离线的多维度识别逻辑；
- 昵称、签名、等级、正文人设、楼中楼被点名、历史前科等信号；
- UID 级长期“遣返名单”/前科记忆；
- 同账号在不同视频重复出现时的跨页识别；
- 账号级清场，而不是只删当前单条；
- “隐藏 @ 大肥鱼召唤评论”逻辑；
- 可解释的 evidence / score。

**不要直接照搬其可选 DeepSeek 精判路径。** Veyr 这里首先使用离线规则，避免每个账号额外调用模型。它的浏览器动画、UI、头像演出均与 VPS 无关，不移植。

### 参考仓库 B：`Mrgaols/bili-ai-comment-filter`

当前核验：仓库存在。

可借部分：

- 评论 AI / 鱼灾多维 score；
- 账号 UID 记忆；
- 昵称、签名、等级、正文、被楼中楼点名、头像信号分层；
- 官方置顶 AI 总结识别；
- 用户可编辑词库；
- 自动隐藏阈值；
- 对同类弱特征做折扣累积，避免单个弱词直接决定全部行为。

Veyr 的落地策略与其浏览器默认 UI 不同：**达到 Veyr hard-delete 条件的评论直接从供模型阅读的集合中删除。**

### 参考仓库 C：`ybyz2/bilibili-dafeiyu-blocker`

当前核验：仓库存在，2026-12-11 仍有更新。

可借部分：

- 简繁体屏蔽词；
- 大肥鱼 / 鲸鱼 / AI 托管类昵称、人设词库；
- `@某某` 召唤型评论清理；
- 油猴脚本中的轻量匹配规则。

### 参考仓库 D：`ZeroTang05/VideoAdGuard`

当前核验：仓库存在，2026-12-14 仍有更新，已包含“AI 评论 / 广告号 / 诈骗引流”三类评论治理和社区共享名单。

可借部分：

- **UID / 作者级**处理思路；
- AI 评论、广告号、诈骗引流分型；
- 本机立即隐藏 + 后台更新共享名单的机制设计；
- 多源主备后端健康检查；
- 社区缓存减少重复判断；
- 视频 AI 文案评分只作为可选扩展，不作为评论过滤默认必经模型调用。

### VPS 实现契约

在现有 Bilibili MCP 的 `get_video_comments` 返回模型之前增加 `sanitize_comments()`，至少支持：

1. **账号级 hard-delete**：已命中 UID blacklist 的账号，其本次返回评论直接全剔除；
2. **硬特征 hard-delete**：昵称 / 签名 / 正文命中高强度鱼灾、AI 托管、模板挂机特征；
3. **模板簇 hard-delete**：同构长文、重复句式、批量复制、短时间大批相似文本形成簇后整簇删除；
4. **楼中楼人机点名信号**：多个不同真人回复都指出“人机 / 大肥鱼 / AI 小号”等，可增加删除判定证据；
5. **营销/诈骗/广告号规则**：与 VideoAdGuard 的分类思路合并；
6. **官方 AI 总结**：不进入模型上下文；
7. **召唤鱼账号的 @ 评论**：按规则直接剔除；
8. **UID blacklist 持久化**：SQLite 或现有 VPS 小型本地 store，不能每次重新从零判断；
9. **统计但不回灌原垃圾**：可返回 `blocked_count / blocked_uid_count / blocked_cluster_count`，不把被删正文再塞给模型；
10. **不调用免费模型逐评论判断**。

内部可以有 score，但 score 只用于 hard-delete 判定。命中账号级、模板簇级或批量行为级规则时允许整账号 / 整簇 / 整批剔除。

## 22.3 第二重：字幕广告/自推/片头片尾裁切

### Gemini 原推荐：`hanydd/BilibiliSponsorBlock`

Gemini 原文当时推荐其众包时间段用于：

- sponsor；
- selfpromo；
- interaction；
- intro/outro；
- filler；
- poi/highlight。

**2026-12-15 当前核验发现：该项目已于 2026-12-04 停止维护，配套服务端已停止，仓库正文也明确说明源码/发布包已清理。**

因此：

- 这个仓库必须保留在计划中，作为 Gemini 原始推荐和“按时间段裁字幕”的设计来源；
- **不能再把它的旧公开 API 写成当前可靠硬依赖**；
- Veyr 仍要实现统一 `skip_segments` 接口；
- 数据来源可以是以后找到的仍活跃镜像、其它众包源、手工章节标记或 Bilibili 自身可用章节数据；
- 没有 skip segment 数据时正常退化到原字幕，不得阻断 Bilibili MCP。

字幕裁切逻辑本身应保留：

`subtitle_line[from_sec,to_sec]` 与 `skip_segment[start,end,category]` 相交时，直接从送入模型的字幕中移除；必要时仅留一个短占位，例如“[04:10-05:55 广告段已跳过]”。

## 22.4 第三重：弹幕抓取 + 高能波峰 + 同文合并 + 纠错/省流雷达

Gemini 原文明确认为弹幕是这套方案的核心，不是附属品。

### 拉弹幕参考 A：`Hakuin123/bilibili-API-MCP`

当前核验：仓库存在。

可借部分：

- Protobuf 实时弹幕获取；
- 弹幕 metadata；
- Bilibili API MCP 的工具组织方式。

它当前主要是 stdio MCP，Veyr 不另起第二套 MCP；只借弹幕 API / parsing 逻辑并接进现有 VPS Bilibili 服务。

### 拉弹幕参考 B：`Nemo2011/bilibili-danmaku-server`

当前核验：仓库存在，较老。

特点：

- 一个请求返回弹幕；
- 服务器侧调用 `bilibili_api` 获取弹幕；
- 返回 `text / dm_time / send_time / mid / color / weight / id / mode / font_size` 等结构；
- 不要求 Veyr 自己处理 protobuf。

用途：作为“简化服务端弹幕接口”的实现参考，不作为主要长期依赖。

### 高能进度条 / API 文档：`pskdje/bilibili-API-collect`

当前核验：仓库已 archived；它说明自己是 `SocialSisterYi/bilibili-API-collect` 的归档复刻。

可借部分：

- `docs/video/pbp.md` 高能进度条；
- `docs/danmaku/*` 弹幕 protobuf / XML / history 等接口说明。

**只作为接口文档参考，不作为活跃依赖。**

### 同文本弹幕合并：`ZBpine/bili-danmaku-adapt`

当前核验：仓库存在，2026-10-23 更新。

真实实现包含：

- 相同文本 + 相同 mode 的弹幕合并；
- merge window；
- 出现次数统计；
- 点赞总数合并；
- 热度排序/高亮。

Veyr 要借的是它的**同文本聚类与计数思想**，不移植浏览器 DOM hook。

### VPS 端弹幕脱水算法

至少实现：

1. 按 15 秒桶统计弹幕密度；
2. 结合 Bilibili 高能进度条 / 本地密度，取 Top 3–5 波峰；
3. 每个波峰只取前后有限窗口；
4. 同文本合并成 `"文本" × N`；
5. 可同时利用点赞 / high-like / count 形成热度；
6. 全片扫描“省流 / 课代表 / 空降 / 恰饭 / 商单 / 广告 / 造谣 / 假的 / 反转 / 误导 / 胡说 / 洗稿 / AI文案 / 标题党 / 避雷 / 错啦 / 纠正 / 偷换概念”等提醒信号；
7. 去重后最多保留少量带时间戳原话；
8. 输出 `danmaku_brief`，不把数千条原始弹幕送给主模型。

目标输出约 200–400 中文字，实际按内容密度自适应，不追求死板字数。

## 22.5 第四重：视频体检 + 章节优先 + 按需字幕

### 参考仓库：`XZXZZX-Ai/bilibili-mcp`

当前核验：仓库存在，2026-12-11 仍有更新。

它目前已经支持：

- `get_video_comments`；
- `get_video_transcript`；
- `get_video_metadata`；
- `get_video_chapters`；
- Bilibili 视频搜索；
- 字幕关键词定位；
- 无字幕时可选本地 ASR；
- 章节 / 进度条分段。

Veyr 现有 Bilibili MCP 不应直接整包替换成它，但必须对照它补我们缺的：

- chapters；
- transcript range；
- timestamped evidence；
- metadata；
- 评论分页和 bounded return；
- 无字幕回退策略（如果 VPS 资源允许再做 ASR）。

### 视频体检

本地 0-token 计算并附在视频上下文头部：

- 播放量；
- 点赞；
- 投币；
- 收藏（若可得）；
- 点赞率；
- 币赞比；
- 时长；
- 字幕来源：人工 / AI / ASR / 无；
- 章节数；
- 被过滤评论数量；
- 弹幕总量与高能波峰数量。

这些是“帮助模型判断内容质量与来源”的轻量 metadata，不需要模型自己从原始字段重新计算。

## 22.6 默认返回契约

长视频 / 普通“看看这个视频”请求默认先返回：

1. 标题 + UP + 时长 + 体检行；
2. 章节目录；
3. `danmaku_brief`；
4. 净化后的少量真人评论；
5. 字幕只给必要摘要或前置片段。

只有用户 / 模型明确需要某段内容时，再按章节或时间范围读取对应干净字幕。

这样避免一次请求把长字幕、几千弹幕、几百评论同时灌进 Context。

## 22.7 与当前工程的部署关系

- 施工位置：现有 **2.5G VPS Bilibili 服务**，不是手机前端主线程；
- 不新增第二台 VPS；
- 不依赖 Windows 本机桥；
- 不新增 LLM 评论分类常驻调用；
- 不改现有 Chat generation 次数；
- Bilibili preprocessing 属于 tool 内部 deterministic work；
- 原始评论/弹幕不进入主 Chat history；
- 若某个外部众包服务失效，只降级对应 segment/highlight 数据，Bilibili MCP 本身继续可用。

## 22.8 验收用例

至少准备以下 fixture：

### A. 鱼灾评论区
- 200+ 评论；
- 含多个重复 UID；
- 含模板 AI 长评；
- 含真人回复点名“人机”；
- 含 @ 鱼账号；
- 含广告/诈骗引流。

验收：
- hard-delete 命中；
- UID blacklist 跨视频生效；
- 被删文本不进入模型 payload；
- 0 额外 LLM calls。

### B. 3000 条弹幕
验收：
- 聚合成 3–5 个波峰；
- 同文本合并计数；
- 纠错/省流/恰饭类带 timestamp；
- 输出体积受限；
- 不把原始 3000 条全部塞给模型。

### C. 40+ 分钟视频
验收：
- 先返回章节/体检/弹幕 brief/净化评论；
- 字幕按范围读；
- 不一次性全量灌 Context。

### D. SponsorBlock 数据源不可用
验收：
- Bilibili MCP 正常返回；
- 仅 skip-segment 功能标记 unavailable；
- 不循环重试；
- 不增加主模型请求。

## 22.9 当前参考仓库清单，后续模型不得遗漏

- `liyupi/dafeiyu-cleaner`
- `Mrgaols/bili-ai-comment-filter`
- `ybyz2/bilibili-dafeiyu-blocker`
- `ZeroTang05/VideoAdGuard`
- `hanydd/BilibiliSponsorBlock`（2026-12-04 已停止维护，只保留设计参考）
- `Hakuin123/bilibili-API-MCP`
- `Nemo2011/bilibili-danmaku-server`
- `pskdje/bilibili-API-collect`（archived，只作 API 文档参考）
- `ZBpine/bili-danmaku-adapt`
- `XZXZZX-Ai/bilibili-mcp`

后续实现前必须重新检查这些仓库的最新状态；若项目迁移/归档，记录替代来源，不得直接从计划中删掉这一能力。

---

# 23. Prompt / 规则老化治理

Gemini 的 Prompt Scrubber 方向保留为维护工具，不抢当前 P0。

## 23.1 Rule Budget

CORE/Style 不无限 append。

新增规则优先：

- 合并；
- 替换；
- 移到针对性 Skill/Workflow；
- 用 Golden Case 替代抽象禁令。

不要硬编码一个脱离实际需求的 600 字绝对上限，但需要有可见预算和增长审计。

## 23.2 Incident Rule Review

由于某次 bug 加的规则应记录来源/日期。

底层 bug 已经修掉时，允许人工审查是否退休该 prompt 规则。

## 23.3 Golden Cases

真实理想对话切片比新增十条抽象语气禁令更适合声线恢复。

## 23.4 用户既有硬边界不得被 Scrubber 当“防御污染”删掉

Gemini B5 已经修正过它早先误删用户硬约束的倾向。

因此 Prompt scrubber 只能：

- 去重复；
- 去已失效事故补丁；
- 识别冲突；
- 给替代建议。

不能擅自削弱已确认的行为约束。

---

# 24. 当前主施工顺序

## P0-A：插件宿主

1. 读取最新 main + tests。
2. additive plugin package/runtime migration。
3. private Storage 原包保全。
4. importer + compatibility report。
5. Request Middleware。
6. Hook Runtime。
7. VPS2 Script Executor + Caddy/auth + systemd limits。
8. `.mcp.json` adapter → External MCP Registry。
9. lazy Skill/reference loading。
10. UI Plugin Manager + runtime status。
11. 四类真实插件 acceptance。
12. 546/rate/token regression。
13. `PLUGIN_COMPATIBILITY.md` / `EXTENSION_GUIDE.md`。

## P0-B：Relay Shield Lite

插件宿主通过后做，不提前污染测试。

## P1-A：MCP 稳定性

- trigger keywords；
- exposure mode；
- schema fingerprint/cache；
- circuit breaker；
- result dehydration。

## P1-B：Memory / Summary / Handoff

- memory_kind；
- lineage；
- motif/era；
- rejected fingerprint；
- soft cooldown；
- shared lexicon；
- Summary source refs；
- Raw rebase / artifact board；
- Handoff raw tail；
- Golden Voice。

## P1-C：Android 体验

- Share Target；
- per-session drafts；
- Input Stash；
- scroll lock；
- jump stack；
- Hold-to-Peek；
- partial quote；
- Branch Diff；
- Named Save State。

## P1-D：Library

- Book Map；
- chunk/hash reuse；
- reading progress/spoiler boundary；
- Marginalia backlink。

## P2

- Cue ecology；
- Storylets；
- Thought Cabinet；
- Landmark/Aftermath；
- Rashomon；
- Persistent Rooms；
- Life Archive resonance；
- Bilibili local dehydration；
- long-term UI ideas。

---

# 25. 明确淘汰 / 不再引用的 Gemini 旧方案

以下项目已经被后续实现或真实源码审计覆盖，未来模型不得从旧 Gemini 导出里把它们复活：

1. 为 durable streaming 从零引入另一整套 durablefetch/LibreChat job manager：现有 generation journal + durable replay 已覆盖核心目标。
2. 重新做 async image submit+poll：已完成。
3. 重新做 Memory Group/Provenance：已完成。
4. 重新做 Workflow preset：已完成。
5. 把 `virtua`、`streamdown`、Dexie 当成“必须安装”：改为 benchmark 决策。
6. 为 Memory 引入 Neo4j/GraphRAG/Qdrant/Redis：当前不做。
7. 每晚固定跑模型 Dreaming：当前不做。
8. 多 Agent 辩论作为普通聊天必经流程：不做。
9. Gemini B29 的长 XML relay reset、system prompt dump、自动毒性探测：不用。
10. “developer role 本身会必然触发安全分类器”的解释没有足够依据，不写进架构事实。
11. Windows 本机桥作为插件脚本默认 fallback：不用。
12. Bilibili 评论 hard-delete 按高召回实现：支持账号级、模板簇级、批量行为级判定；命中后整账号、整簇或整批直接剔除，不进入模型上下文。
13. 把旧 Prompt 硬约束都视为“防御性污染”删掉：Gemini 自己后来已撤回这种误判。
14. 每轮用额外模型 Router 决定工具/插件：不做。
15. 因插件兼容而恢复全历史前端上传：绝对不做。

---

# 26. 新增测试清单

P0 至少新增：

```text
veyr-plugin-import-codex.test.mjs
veyr-plugin-import-claude.test.mjs
veyr-plugin-request-middleware.test.mjs
veyr-plugin-hooks-runtime.test.mjs
veyr-plugin-mcp-adapter.test.mjs
veyr-plugin-script-executor-contract.test.mjs
veyr-plugin-runtime-degradation.test.mjs
veyr-plugin-token-rate-invariants.test.mjs
veyr-plugin-first-round-compaction-regression.test.mjs
veyr-plugin-compatibility-report.test.mjs
```

必须验证：

- plugin inactive 请求字节/消息不变化；
- provider call count 不变化；
- compact first round 不回退；
- unsupported hook 不导致整个 plugin 崩溃；
- executor offline 时 partial degradation；
- package original hash 可复核；
- `.mcp.json` 不产生第二套 registry；
- lazy Skill 未触发不进入 prompt；
- script hook timeout 后主 Chat 能继续；
- stale package/hash 不执行错误版本脚本。

---

# 27. Extension Guide 必须写给未来能力较弱的模型

P0 合并时同步创建 `docs/VEYR_PLUGIN_COMPATIBILITY.md`，至少包含：

1. Veyr Plugin IR 图；
2. Claude/Codex manifest mapping；
3. Hook event mapping matrix；
4. `.mcp.json` mapping；
5. VPS executor request/response schema；
6. package Storage 路径；
7. systemd service/Caddy endpoint；
8. env compatibility；
9. rate/token invariants；
10. 546 regression explanation；
11. executor offline degradation；
12. how to add a new adapter；
13. how to diagnose “插件装了但没调用”；
14. test commands；
15. rollback steps。

未来模型不得只看代码猜架构。

---

# 28. Gemini 建议来源与本文件的归属规则

本文件把 Gemini 两份大导出里的建议视为“外部设计输入”，不是 Veyr 原先已经说过的话。

Gemini 的主要提案来源已经拆为以下内部审计片段：

```text
A18  总体架构/35问/UI/Memory/Summary/MCP/Library/Prompt
A23  开源仓库参考
A26  Memory/Summary 外部方案
A29  Bilibili 脱水
B5   对 A18 的重要纠错：保留开关、Pending关系性、不要误删硬规则
B8   跨领域设计/长期空间/记忆生态/系统老化/未来脑洞
B11  零代码 MCP/生图/断流
B14  外部开源参考
B20  Plugin + Hooks
B23  👿 + Guardrail 组合想法
B26  API/system placement 讨论
B29  relay 注入旧方案
```

后续优先级与实现判断属于 **2026-12-15 Veyr + 用户共同确定的审计结论**。

从本文件完成后：

- 日常施工不再主动搜索两份 Gemini 大导出；
- 要追 Gemini 逐字原文才回查；
- 如果本文件与更晚用户明确决定冲突，以更晚决定为准；
- 如果本文件与最新 main 已完成代码冲突，先核查代码是否确已实现并满足验收，再更新本文件状态，不得盲目重做。

---

# 29. 最终验收定义

当前阶段真正完成的标志不是“计划看起来很完整”，而是：

### 插件宿主

- 用户能在 Android Veyr 导入一个真实外部 Agent Plugin 包；
- Veyr 能识别其 manifest/Skill/Hook/MCP/script；
- request middleware 真正影响同一轮 provider request；
- hooks 真运行；
- VPS2 scripts 真运行；
- MCP 真接进现有 Registry；
- unsupported 部分明确显示；
- 没有 DSH/Codex CLI/Claude Code 也能工作；
- 没有纯 Prompt 伪装成完整兼容；
- 不多打一轮普通模型请求；
- 不复活 546；
- VPS2 离线时能部分降级且不丢脚本资产。

### Gemini 审计

- 已完成能力不会被未来模型重复施工；
- 仍缺能力已经按 P1/P2/P3 保存；
- 旧错误建议明确淘汰；
- 两份大导出不再是日常依赖；
- 新模型只读本文件 + 最新 main 就能知道“先做什么、不能删什么、哪些以后仍要做”。

这才算本轮交接完成。

---

# 30. Gemini 能力完整审计附录：此前正文未单列的小项

本附录用于防止“低优先级 = 被遗忘”。状态含义：

- **DONE**：当前 main 已覆盖核心目的，禁止照旧建议重做。
- **P1/P2/P3**：仍有增量，按前文梯队执行。
- **BENCHMARK**：只能先实测，不能因 Gemini 推荐就换库。
- **DEFER**：保留设计，但当前资源/链路不合适。
- **DROP**：旧建议已被后续事实推翻或不适合当前架构。

## 30.1 网络、多窗口、本地状态

- **Detached durable completion / reload replay：DONE。** generation journal + durable replay 已覆盖核心目的。
- **按 session 分离 generation state：DONE/基础已在现有多会话 runtime。** 后续只修真实串线 bug，不再重造全局 stream manager。
- **`BroadcastChannel` 多标签页 leader election：P2。** 用于共享 Supabase Realtime/config/cache 状态、减少同一设备多标签页重复监听；不能把不同会话的独立 generation 合并成一个 leader。
- **全应用 IndexedDB local-first + syncQueue：DEFER。** canonical truth 仍为 Supabase；当前先做 per-session draft/Input Stash。不要把整个 Veyr 改造成离线第一数据库。
- **离线 Outbox Queue：P2。** 只有实际出现“离线时用户希望先排队，恢复网络后自动发送”需求时实现；必须防重复 generation，沿用 generation identity。
- **免费模型池自动 failover proxy：DEFER。** 上次 rate/resource 事故后，不接受无界自动轮询；未来若做，最多 bounded fallback + provider cooldown，并计入 telemetry。

## 30.2 Prompt Cache / 工具暴露

- **工具 schema 稳定排序：DONE/现有代码已有稳定排序路径。** 不重新造。
- **动态时间放 turn-local tail：已有 prompt-cache 测试基础；VERIFY。** 只有测试证明动态时间仍污染稳定前缀才改。
- **按开关关闭不用的 Search/MCP schema：保留现状。** B5 已纠正 Gemini 早先“把开关藏起来/合并工具”的误判。
- **固定深度 Injection / Author's Note 思路：P2。** 只作为未来 Prompt placement 策略，不应绕开 Plugin Request Middleware。
- **每轮再调用 Router 选择工具：DROP。** deterministic keyword + existing lightweight router 优先，不能为省 schema 反而增加模型调用。

## 30.3 网页脱水 / Scrapling

- **用免费模型实时清洗网页：已撤销。** 当前已有 deterministic/local prefilter，禁止复活免费模型热路径。
- **`trafilatura` / `readdown` / DOM-less readability：BENCHMARK。** 如果 Scrapling 实际仍返回太胖，再拿真实网页样本比较正文保真、CPU、字符压缩率；不因 Gemini 宣称 benchmark 就直接换。
- **网页快照持久化：P2。** 对真正重要来源保存清洗正文 + canonical URL + 抓取时间，避免死链。

## 30.4 Memory 外部架构参考的最终结论

- **SimpleMem 的“写入时上下文独立化”：P1 原则。** 每条 Memory 应脱离当时窗口仍可理解，同时保留 provenance，不把模糊“他/那里/刚才”直接固化。
- **SimpleMem 的“信息熵门槛”：不做数学 entropy 系统。** 采用现有候选筛选 + memory_kind/去重复规则即可。
- **三视图检索（semantic + lexical + metadata）：DONE/基础已由 hybrid retrieval + group metadata 覆盖。** 后续 Shared Lexicon 是精确 lexical 增量。
- **Memobase buffer-then-flush：DONE/现有 Memory Extract 已按间隔批处理。** 不另造 flush daemon。
- **Graphiti 双时态：P1 吸收为 lineage/validity，DROP Neo4j。**
- **A-Mem/FlexA-Mem 链接：P1 只吸收 motif/lineage，不构造重型图谱。**
- **Hermes no-LLM hot path：作为持续原则。** 检索/冷却/去重优先 deterministic，模型仅用于真实语义歧义。
- **Honcho Dreaming：P3。** 当前不允许固定夜间 API 成本。
- **GraphMemory 六变量情绪/意义衰减：DROP 复杂分数。** 用户已明确不希望模型靠标签演情绪；只保留 freshness、validity、motif 等可解释结构。
- **Commitment List / due_at：P2。** 如果未来要做承诺/日期追踪，优先走 Task/Reminder/Storylet，不把所有 Memory TTL 化。

## 30.5 Summary 外部参考

- **CogCanvas Verbatim Artifact Board：P1，已转化为 Source Refs + Artifact/Correction Board。**
- **Anchored Iterative Summary：P1。** 平时增量，定期 raw rebase；Gemini A26 的“绝对禁止全量重新总结”不作为铁律，因为长期漂移时 clean rebase 反而必要。
- **压缩恢复清单：P1。** last raw turns、latest correction、open promises、Task Checkpoint 进入 Handoff/State Ledger，不另做一个万能 Summary。

## 30.6 UI 其余 20 项

- **visualViewport/`100dvh` 键盘适配：VERIFY/P1 bugfix。** 只在 Android 实测有遮挡再修，不另造 UI 框架。
- **图片全屏缩放 + Cache API：P2。** 现有图片若仍重复下载再补。
- **模型/Provider 极简状态脚标：P2。** fallback/tool use 时显示即可。
- **长按 Regenerate 快捷项：P2。** 换模型/更简短/开搜索属于糖，不抢核心。
- **Emoji Marker 光标插入：P2。** 若当前 Input Decoder marker 仍需要手动输入则补 `selectionStart` 插入。
- **单分支 `<1/1>` 隐藏：P1 小修。** 有 sibling 才显示 pager。
- **原地无损重试/半截挽救：现有 durable replay 已覆盖大部分。VERIFY。** 只补 UI 上“保存半截/继续”而不重造 generation runtime。
- **Thread Compilation：P2。** 选若干消息装订成 Wiki/Letter/文档。
- **Command Wheel / Quick Switcher：P2。** 与现有首页结构兼容，不替换主页。
- **Scene Stage Header：P2 RP。** 当前场景/地点/在场角色/目标作为 UI 状态头，不把整块每轮塞进模型。
- **后台语音共听/断点续播胶囊：P3。** 先不引入新音频状态机。

## 30.7 代词与固定称呼

Gemini 提过“summary/memory 写错用户性别代词”的风险。当前仓库未检出独立的代词校验层。

**P1 小修：**

- Memory Extract / Summary/Handoff 生成提示明确用户男性指代；
- 后处理只针对“文本明确指向当前用户”的结构字段做校验，不能全局正则把引用中其他人的“她”替换掉；
- 若生成结果在 current-user referent 上出现冲突，标记 extraction validation failure 或局部修复，不再多调用一个模型。

## 30.8 Novel / Map / RP 创作工具

Gemini 推荐的 Pagekin/Noveler/Lore-weave/Azgaar Tools 只保留设计模式：

- **章节蓝图 + 人物时间线 + 伏笔 tracker：P2 Novel。**
- **Director 低输入写作流：P2。** 不替代用户已有写作方式，作为可选模式。
- **Novel canon → RP Room：P2。** 用现有 Worldbook/room Skill 连接，不复制正典库。
- **Azgaar 国家/城镇 → Wiki 卡片导出：P2。** 只从选中实体导出，不全地图批量生成模型文本。
- **文学去八股 Prompt 包：BENCHMARK/可做 Workflow Skill。** 不把第三方 prompt 当核心人格规则。

## 30.9 长期空间、环境式记忆与视觉糖

以下全部保留为 P2/P3，不删除：

- Dwarf Fortress 式历史铭文；
- Lifestreams 时间卡片；
- programmable attention；
- Berrypicking/Memex trails；
- Decaying afterglow；
- Inline blame/CodeLens 式来源提示；
- contested oral history；
- Desk/Hearth；
- Stratigraphy；
- Ghost in the Margins；
- Mood Palette Shift；
- Patina/Wear-and-Tear；
- Silent Co-Presence；
- sealed time-bets；
- quarterly/annual Chronicle。

它们是长期产品气质，不得被未来模型误称为“已否决”；当前只是排在 P0/P1 后。

## 30.10 数据源补充

- **天气/节气/月相：P3 彩蛋。** 不应常驻调用或占 prompt。
- **GitHub Gist/private repo read bridge：已有 GitHub connector 思路，P2。** 优先复用连接器，不另造抓取器。
- **音乐歌单/历史：P2/P3。** 用户已有网易云使用习惯，可先支持手动 JSON/导出文件，避免新 OAuth 工程。
- **deterministic TRPG rules engine：P2。** 有明确 campaign 需求再接，不把所有 RP 强制规则化。
- **museum/public archive APIs：P3 source connector。**
- **OPDS：DEFER，直到有可靠远程 endpoint，不能假设电脑在线。**

---

# 31. 当前计划的最终“不可偷换”一句话版

后续模型如果只读一段，请读这一段：

> **先把 Veyr 做成真正的外部 Plugin Host：兼容 Claude/Codex package，Request Middleware 直接作用于现有一次 generation，Hooks Runtime 支持 deterministic + VPS2 scripts，`.mcp.json` 进入现有 Registry，Skill 仅 lazy 辅助；VPS2 脚本执行器是 P0，电脑不是 fallback，赶时间不能删脚本；插件不得增加普通会话模型调用、不得重发完整历史、不得复活 546。完成后做 Relay Shield Lite，再按 P1 补 MCP 稳定性、Memory lineage/soft cooldown、Summary source refs/Handoff raw tail、Android Share/Draft/Stash/Jump、Library Map/Marginalia。Gemini 已实现项目严禁重做，P2/P3 设计保留但不能挤占 P0。**