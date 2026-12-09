# VEYR OPEN BUGS / PENDING FIXES — 2026-11-28

> Purpose: persistent engineering scratchpad for confirmed open items plus the most recent repair/verification record, so a new thread can resume without reconstructing state from chat history.
> This file records status and verified deployment facts; implementation lives in source/migrations.

## LOW-DATA / EXTERNAL MCP — 2026-12-02

### DATA-01 Mobile-data mode — IMPLEMENTED
- Added a user-visible low-data toggle; fresh installs default on.
- Same-origin JS/CSS/fonts/images are cache-first in low-data mode. Cached fonts/images no longer start an unnecessary network request before returning the cache.
- HTML navigation remains network-first/no-store so deployments can still publish fresh asset filenames.
- Ordinary Chat newest-page/selected-branch refresh is reduced from 100 to 50 rows; explicit older-history loading remains available.
- Existing image gallery already prefers 512px WebP thumbnails and keeps original objects for click-through, so no duplicate thumbnail system was added.

### MCP-REMOTE-01 Railway "Application not found" / non-JSON diagnostics — IMPLEMENTED
- External MCP proxy now parses JSON defensively and reports a bounded body preview for HTML/text responses.
- Railway's 404 "Application not found" is recognized as an invalid or unbound public domain instead of a generic MCP protocol failure.
- Added a Veyr Source Gateway registry preset.
- A saved Railway endpoint must still point at the service's live public domain; the app cannot discover a replacement Railway domain without Railway account/API access.


## RESOLVED THIS THREAD — Prompt/runtime release repair

### PROMPT-01 Ordinary Chat versioned Prompt pipeline was empty on remote — RESOLVED
- Remote audit before repair returned:
  - `prompt_templates`: 0 rows / 0 active rows.
  - no `channel_config.app_chat`.
  - no active `generation_ports.app_chat`.
  - no active `conversation_profiles.app_chat`.
  - `user_settings.system_prompt` length = 0.
- Root cause: the safe Veyr remote release only approved `*_veyr_*.sql` migrations. The historical V4.1 migrations that originally seeded `app_chat` Prompt/runtime rows were not part of the remote migration history. The later `20261127204500_veyr_app_chat_behavior_prompt.sql` only repaired an already-existing app_chat profile, so a completely missing profile could pass through without being created.
- Repair migration: `20261128034000_veyr_app_chat_prompt_repair.sql`.
- Repair is deliberately narrow. It does not replay the old V4.1 seed migration and does not recreate companion / CLI / sofa / legacy-author surfaces.
- It sources the ordinary chat model from canonical `llm_providers + enabled_models`, creates only the missing `app_chat` channel/port/profile, and seeds:
  - `syzygy_base` (internal compatibility key; content is Veyr)
  - `app_chat_reply_style`
  - `app_chat_rules`
- The migration now fails closed if exactly one active app_chat channel / generation port / conversation profile or all three Prompt layers are not present.
- Successful production release HEAD: `d7d2ffccf1a11662369151bacdb66882e4e9a247`.
- Successful release applied three pending migrations together:
  - `20261128032000_veyr_wiki_relationship_weights.sql`
  - `20261128033000_veyr_wiki_relationship_signal_rpc.sql`
  - `20261128034000_veyr_app_chat_prompt_repair.sql`
- Post-release SQL verification:
  - `prompt_count = 3`
  - `identity_prompt = syzygy_base`
  - `style_prompt = app_chat_reply_style`
  - `rules_prompt = app_chat_rules`
  - `app_chat_model = gpt-5.6-sol`
  - `uss_length = 0`
- Result: ordinary Chat now resolves through the versioned Prompt stack rather than silently running with an empty base Prompt.
- Next content task is qualitative tuning: teach the three Prompt layers to sound and behave more like Veyr after functional testing is stable.

### RELEASE-01 Database sync regression/release-chain drift — RESOLVED
- Two earlier Wiki relationship migrations had remained unapplied because regression tests failed before preflight.
- One failure was stale relationship-review test wording/threshold expectations.
- Another failure was the release-order manifest omitting newly-added Veyr migrations.
- Regression coverage now includes the app_chat repair migration and current relationship implementation.
- Full release gate passed 591/591 tests, then remote preflight and apply both succeeded.
- A separate cosmetic workflow bug was found after the successful release: the Release summary used nested shell backticks around the HEAD/project strings, causing harmless `command not found` lines after deployment. Fixed in `.github/workflows/sync-veyr-database.yml` (commit `e56160c385aff876279315741f8fb040f219a41d`).

## CROSS-SURFACE PROMPT / RP AUDIT — 2026-11-28

### PROMPT-02 Prompt systems are currently split across several runtimes — AUDITED
- Ordinary Chat is now the only surface using the repaired versioned `conversation_profiles -> generation_ports -> prompt_templates` stack end to end.
- Ordinary Chat effective core order in current runtime is:
  1. identity / CORE (`syzygy_base`)
  2. rules / BEHAVIOR (`app_chat_rules`)
  3. style / CONSTRAINTS (`app_chat_reply_style`)
  4. optional `user_background`
  5. active session `skill_*` prompts
  6. per-turn additions such as Memo recall, Timeline, Search guidance, social review gate, archive recall and asset manifests.
- Publishing a new version of one Prompt name does not overwrite other Prompt names. The repair migration only inserted missing rows and does not overwrite later user edits.
- Tool registration is separate from Prompt composition. Prompt edits do not unregister MCP tools, Library, Search, image or Wiki calls. A contradictory Prompt/Skill can still semantically discourage or misuse a tool, so effective Prompt + exposed-tool inspection is desirable.
- Several product surfaces still use independent prompt stores and therefore do NOT automatically inherit the ordinary Chat Veyr core:
  - RP: NPC system prompt + room Worldbook + room Skills + linked Chat context.
  - Forum: per-slot `forum_ai_profiles.system_prompt`.
  - Novel: page-local outline/writing/summary/character prompts.
  - Game Bubble Chat: `bubble_chat_system_prompt`.
  - Snacks / Syzygy Feed: legacy `user_settings` prompt fields + built-in overlays.
  - Letters: legacy base system prompt + letter reply prompt.
  - Lounge has both a frontend path and a server worker path; see LOUNGE-01.
- Prompt Library currently displays versioned `prompt_templates` bindings, not every independent legacy/special-surface prompt. It is therefore not yet a universal Prompt registry.
- Desired future diagnostic: per-surface “effective Prompt inspector” that lists exact layers in order, their source/version, and currently exposed tool names without making a paid model call.

### LOUNGE-01 Server Lounge worker can be missing required sofa rule Prompts — RESOLVED 2026-11-29
- `conversation-dispatch/lounge.ts` loads app_chat identity/style plus the sofa's `routing_config.rules_prompt_name`.
- It throws `cloud prompt unavailable` when any referenced Prompt name is missing.
- Live Prompt audit after repair showed only the three ordinary Chat Prompt rows; old `sofa_daily_rules` / `sofa_work_rules` were not reseeded by the narrow repair.
- Therefore a sofa still referencing either old rule name can fail before any model call.
- No paid Lounge test is required to establish this risk. Decide whether Lounge is kept before reseeding/migrating its rules.
- Implemented: Lounge remains an optional/lazy historical surface. Missing or blank supported sofa rules now resolve to deterministic built-in Veyr fallbacks in shared code; identity/style Prompt rows remain strict requirements, duplicate/unknown rule bindings still fail closed, and fallback provenance is recorded in `prompt_versions`. The fix does not reseed legacy `sofa_daily_rules` / `sofa_work_rules` rows.

## P0/P1 — RP runtime parity / continuity

### RP-01 RP does not inherit ordinary Chat CORE/BEHAVIOR/CONSTRAINTS
- `RpRoomPage` calls `openrouter-chat` directly with `module='rp-room'`; it does not call `conversation-dispatch`.
- NPC request system layers are currently:
  1. speaker-label / selected-NPC identity constraint;
  2. selected NPC card `system_prompt`;
  3. room Worldbook;
  4. enabled room Skills;
  5. explicitly linked ordinary Chat messages;
  6. latest player/narration input.
- This isolation prevents ordinary Chat Prompt repairs from overwriting RP character cards, Worldbook or RP Skills.
- It also means a “Veyr NPC” does not automatically inherit the ordinary Chat Veyr CORE. If desired, this needs an explicit reusable Veyr RP base/Skill rather than relying on USS or accidental inheritance.

### RP-02 Rule files and Library files are two distinct paths — PINNING IMPLEMENTED
- RP Dashboard supports importing `.txt/.md/.json` as a Skill. Imported instructions are published into the shared versioned Skill Library and immediately enabled for that room; the full Skill is injected as a system layer on NPC turns.
- This remains the correct path for a stable rule document that should always govern the room in full.
- RP now also supports room-level pinned Library files:
  - up to 6 parsed Library files can be pinned per room;
  - every NPC turn reads the first 2 chunks of each pinned file, capped at 3500 characters per file, and injects those excerpts as stable room context;
  - a pinned file that cannot be read fails closed instead of silently letting the NPC answer without the promised context;
  - when RP tool calling is enabled, `library_read/library_search/library_neighbors` are automatically exposed while files are pinned, so the model can continue deeper using the explicit file id;
  - when tool calling is disabled, the pinned opening excerpts still enter context.
- Arbitrary unpinned Library files remain on-demand MCP material and are not automatically injected.

### RP-03 Native dice tool — IMPLEMENTED
- The main MCP now registers `roll_dice` as a local native tool.
- It uses `crypto.getRandomValues` rather than model-generated numbers.
- Supported expressions include ordinary `NdM`, `kh/kl`, positive/negative modifiers, labels and bounded repeats.
- Results return individual dice, kept/dropped dice, subtotal, modifier and total.
- Arbitrary code execution remains a separate capability; ordinary TRPG checks do not require a full Python sandbox.

### RP-04 RP branch/edit/regenerate parity — IMPLEMENTED
- `rp_messages` now has parent-linked topology and branch position; `rp_sessions` tracks current/root message ids.
- Existing linear rooms are backfilled into one parent chain by the RP branching migration.
- RP supports edit-and-branch, NPC reply regenerate as a sibling branch, sibling switching and branch-safe deletion with child reparenting.
- Model context reconstructs only the selected RP branch.
- RP compression uses its own branch-scoped cache with ancestry checks; the old room-wide RP cache is only a one-time continuity bridge when its boundary belongs to the selected branch.
- Database migration, Edge runtime and validation-gated frontend deployment all passed for the released branch implementation.

### RP-05 RP memory is intentionally different from ordinary Chat memory
- RP does not currently run ordinary Chat Memo/Memory injection or `conversation-dispatch` memory layers.
- RP continuity currently comes from Worldbook, NPC cards, room Skills, linked Chat messages, chronological RP history and RP compression summary.
- Global memory extraction explicitly excludes ordinary roleplay / interactive fiction / gameplay progression from task checkpoints.
- This protects personal/global memory from fictional canon contamination, but RP needs its own explicit canon/state memory if richer long-running campaigns are desired.
- Recommended direction: room/story-group canon memory separated from personal Memory Vault, with explicit opt-in links to selected real Chat facts.

### RP-06 RP compression engine is useful but its summary Prompt is too generic
- Existing RP compression is incremental and resumable:
  - default recent window 10 messages;
  - RP range 5–20;
  - default room context cap 32k, configurable 8k–128k;
  - default trigger ratio 0.65;
  - cached summary is refreshed only after enough new compressible messages.
- Current summarizer Prompt is shared with ordinary work chat and asks mainly for preferences, decisions, commitments and open questions.
- For RP this can lose scene location/time, positions, injuries/status, relationship changes, inventory/resources, unresolved hooks, known-vs-hidden information, exact names/titles, check/dice outcomes and world-state changes.
- RP history preserves speaker labels as `【speaker】content`, but all compressed history is structurally passed through the summarizer rather than a richer state schema.
- Current RP cache is room-wide `compression_cache(module='rp', conversation_id)`; it is not branch-aware.

## SUMMARY / MEMORY RESEARCH FOUNDATION — 2026-11-28

This section records the external design audit requested before implementing the Veyr summary rewrite. It is a design synthesis, not a copy of any single vendor prompt.

### RESEARCH-01 OpenAI public material
- No public source was found that exposes ChatGPT's current internal production Memory prompt verbatim.
- OpenAI does publicly document the current product-level distinction between a high-level memory summary and the underlying sources/history; the visible memory summary can be corrected by the user.
- OpenAI's official Agents SDK / Cookbook publishes a concrete conversation-summarization example with several principles directly useful to Veyr:
  - preserve complete turn boundaries rather than trimming arbitrary individual messages;
  - keep a recent tail verbatim and summarize the older prefix;
  - perform contradiction/reversal checks;
  - preserve temporal ordering and let the newest valid state supersede stale state;
  - mark uncertainty instead of inventing;
  - use structured sections specific to the task;
  - preserve tool outcomes/errors/codes when they matter;
  - trim bulky tool output before sending it to the summarizer;
  - choose the summarizer model based on quality/cost needs rather than automatically using the visible chat model.
- OpenAI Sandbox Agent memory docs also use progressive disclosure: a small top-level memory summary/index, more detailed memory notes below it, and rollout/session summaries opened only when needed. Veyr already has analogous raw Chat Archive + Memory + summary/checkpoint layers and should keep them distinct.

### RESEARCH-02 Anthropic public material
- Anthropic explicitly describes good compaction as high-fidelity distillation and warns that aggressive compaction can lose details whose importance only becomes clear later.
- Their recommended tuning direction is recall-first: maximize retention of relevant information first, then remove proven redundancy.
- Current Anthropic compaction supports:
  - a recent verbatim tail;
  - threshold or on-demand compaction;
  - custom compaction instructions;
  - a separate cheaper summarizer model;
  - continued access to external memory/search after compaction.
- Anthropic's documented default structured continuation summary tracks task overview, current state, important discoveries, next steps, and context to preserve.
- Their docs explicitly call precise early-detail recall / exact multi-variable state a weaker fit for aggressive compaction. This reinforces Veyr's requirement that raw history remains searchable and that summary compression is conservative for RP.
- Anthropic's newer memory research also uses a hierarchy: a small always-injected top layer acts as an index; deeper notes/transcripts are searched only when relevant.

### RESEARCH-03 Google / Gemini Memory Bank
- Google's managed Memory Bank does not expose a single universal internal extraction prompt, but it exposes the important control surface:
  - memory topics define what is worth persisting;
  - few-shot examples teach expected phrasing/selection;
  - memory perspective can be configured;
  - consolidation updates/removes stale memories instead of only appending;
  - memory revisions preserve how a memory changed;
  - similarity retrieval injects only relevant memories.
- Default managed topics distinguish user information, preferences, key conversation/task outcomes, and explicit remember/forget instructions.
- For Veyr this supports explicit type-specific retention rules and revision/reconciliation rather than a vague "summarize what matters" instruction.

### RESEARCH-04 SillyTavern Summarize extension
Source paths audited:
- `public/scripts/extensions/memory/index.js`
- `public/scripts/extensions/memory/settings.html`

Useful mechanics:
- the current summary is directly editable in a textarea;
- Restore Previous exists;
- Summarize Now exists;
- automatic updates can be paused while manual update remains available;
- update interval is user-configurable; current upstream default is 10 messages and 0 disables interval-triggered auto-summary;
- optional word-count trigger;
- target summary length and response token limit are separately configurable;
- raw mode can summarize only messages not yet summarized;
- maximum messages per summary request is configurable;
- summary injection position, in-chat depth and role are configurable.
- The default conceptual update is "existing summary as base + new facts", not full-history re-summarization every time.

Veyr should borrow the controls and incremental semantics, not SillyTavern's exact default prompt.

### RESEARCH-05 Open WebUI context compaction
Source audited:
- `backend/open_webui/utils/context_compaction.py`

Its default compaction input explicitly separates:
1. previous summary;
2. messages being compacted;
3. recent messages that remain in context.

Its prompt asks to preserve decisions, user preferences/constraints, files/artifacts/tool results/code changes, current task state, unresolved questions and next steps, while staying factual.
It stores a compaction checkpoint on a whole-turn user boundary.
This three-part input shape is a strong fit for Veyr because the summarizer can avoid duplicating recent raw messages while still understanding what comes immediately after the compressed prefix.

### RESEARCH-06 Letta / Letta Code
Source paths audited:
- `letta-ai/letta-code/src/skills/builtin/self-configuration/references/compaction-prompt-patterns.md`
- `letta-ai/letta-code/src/agent/prompts/letta.md`

Useful patterns:
- sliding-window compaction is the default recommendation: summarize older messages, keep recent raw messages;
- companion-specific prompt patterns explicitly preserve names, dates, projects, preferences, commitments, stories, recurring references and exact phrasing when wording has relationship/emotional significance;
- user feedback/corrections and tone shifts are first-class continuity data;
- when details cannot fit, the summary stores lookup hints / search terms for later recall;
- all raw conversation history remains recallable/searchable outside the active context;
- memory/in-context blocks are kept lean while details live in searchable external context;
- compaction model can be separate/cheaper;
- summary hard limits exist as guardrails, not as the primary semantic retention rule.

This is the closest public reference found to the user's Veyr/companion continuity requirements.

### RESEARCH-07 Mem0
Source audited:
- `mem0ai/mem0/mem0/configs/prompts.py`

Useful pattern:
- memory reconciliation is explicitly modeled as ADD / UPDATE / DELETE / NONE rather than endless append-only notes;
- a new fact is compared with existing memory before changing state;
- equivalent facts remain unchanged; richer valid facts can update a prior entry; contradictions can delete/replace stale state;
- user-memory and assistant/agent-memory extraction are separate prompt surfaces.

Veyr should borrow this operation model for the "current important facts" block and for long-term Memory cleanup. It directly supports the user's requirement that Veyr identity/attribution must not collapse into generic "model/user" wording.

## SUMMARY-ARCH-01 Final Veyr summary architecture

### Canonical data layers
1. **Raw history**: immutable canonical evidence, always searchable. Compaction never deletes it.
2. **Current runtime summary**: compact model-facing continuity state for the current branch.
3. **Long-term Memory**: confirmed + pending cross-thread facts/preferences/identity continuity.
4. **Session checkpoint**: tiny task-progress marker, separate from both summary and Memory.

Do not merge these layers.

### Current summary format
For RP, store one current summary with four compact sections:

1. **Chronology / scene events**
   - preserve order;
   - first-level compression keeps roughly one event unit per 1-2 meaningful turns;
   - each unit records the delta: who did/said what, consequence, and what state changed;
   - compress wording/repetition before dropping events.

2. **Current effective facts**
   - one reconciled current-state list only;
   - update using ADD / UPDATE / DELETE / NONE semantics;
   - prior facts are carry-forward candidates, not a second visible block;
   - newer canonical events amend/supersede stale values while preserving the fact that an important reversal/lie/correction occurred when relevant.

3. **Exact quote anchors**
   - normally 1-3 short verbatim quotes;
   - retain only when wording itself carries plot, relationship, promise, lie, boundary, rule, password/prophecy, or search value;
   - preserve speaker attribution;
   - these anchors also provide high-quality keywords for Chat Archive recall.

4. **Lookup hints**
   - for important detail too large to retain verbatim;
   - include topic + distinctive exact search terms/names;
   - raw history remains the source of truth.

Empty sections/fields should not be emitted merely to satisfy a template.

### Summary budget
- The former fixed "800 Chinese characters / 550 output tokens" RP policy has been retired.
- Chat/RP summary output budgets are now user-configurable; the previous 1800/2800 values remain defaults rather than runtime constants.
- If the summary exceeds budget, reduce in this order:
  1. ornamental prose;
  2. repeated affect/emotion phrasing;
  3. redundant explanations;
  4. merge adjacent older event units into scene/arc units;
  5. retain unique state changes, revelations, relationships, injuries/status, item transfers, checks/dice outcomes, commitments and exact quote anchors.
- Only older layers become coarser; recent compressed history retains finer turn-level chronology.

### Incremental update input
Each refresh should give the summarizer three explicitly separated blocks:
- `PREVIOUS_SUMMARY`
- `MESSAGES_BEING_COMPACTED`
- `RECENT_RAW_MESSAGES_KEPT`

The recent raw tail is context for interpretation and MUST NOT be redundantly copied into the summary unless it changes persistent state or contains a quote anchor.

### Update logic
Before output:
1. read the previous summary as current state;
2. process new compacted messages chronologically;
3. detect contradictions, corrections, lies revealed as lies, reversals and superseded states;
4. reconcile the current-facts block;
5. retain unchanged facts without re-deriving them from old raw history;
6. add new durable facts/events;
7. keep uncertain claims explicitly uncertain;
8. never invent a missing event or attribution.

## SUMMARY-UI-01 Expose the current summary for direct user editing
Borrow the useful SillyTavern controls:
- Current Summary textarea/editor;
- Save;
- Summarize Now;
- Pause / Resume automatic refresh;
- configurable update interval;
- optional Restore Previous single-step backup if inexpensive to implement.

Manual edits become authoritative input for the next incremental refresh. The summarizer may amend them only when newer source messages actually change the underlying state.

### Explicitly rejected Operit-style UI
Do NOT render every historical summary inline while the user scrolls backward through the original conversation.
Reason:
- the user reports this UI is difficult to render reliably and can crash/flash;
- Veyr already keeps searchable raw history;
- current-summary editing provides the useful control without duplicating historical summary surfaces.

A single lightweight previous-summary backup/restore is sufficient; no summary timeline is required.

## SUMMARY-CADENCE-01 Make refresh cadence configurable
- Current Veyr hard-codes `MIN_NEW_MESSAGES_BEFORE_RESUMMARIZE = 5`.
- Replace the hard-coded refresh cadence with a setting.
- Proposed default for long-form RP: 12 new compressible messages.
- UI range can follow the SillyTavern lesson: allow a reasonable integer range and allow 0 to pause automatic interval refresh.
- Pause must not disable manual Summarize Now.
- Keep the existing context/token threshold as the primary trigger for first compaction.
- Optional later enhancement: a token/word-growth trigger in addition to message count; do not require it for the first implementation.

## SUMMARY-PROMPT-01 Prompt family, not one universal prompt
Do not use one generic "conversation compressor" prompt for all surfaces.

### RP prompt must prioritize
- chronology and 1-2-turn event granularity at the first compressed layer;
- speaker attribution;
- world/scene state;
- relationships;
- injuries/status;
- inventory/resources;
- known vs hidden information;
- lies, corrections and revelations;
- checks/dice outcomes;
- unresolved hooks;
- exact quote anchors;
- lookup hints.

### Ordinary Chat / engineering prompt must prioritize
- user's explicit request and constraints;
- chronological milestones;
- decisions + rationale;
- files/paths/IDs/configuration values;
- tool calls and results that affect next work;
- errors/fixes/failed approaches;
- current state/blockers;
- pending work;
- important exact wording/corrections;
- lookup hints.

Both prompts share:
- contradiction/reversal check;
- temporal ordering;
- newest valid state wins;
- uncertainty marking;
- no invention;
- previous summary + new compacted messages + recent raw tail;
- output only the summary structure.

## SUMMARY-PROMPT-02 User-finalized prompt text — freeze wording until implementation review

### RP
```text
维护本段 RP 的连续摘要。依据已有摘要与新增对话更新，不续写剧情，不补写未发生信息。
按时间写清实际经过，优先压缩重复措辞与装饰描写，每 1—2 个实质变化回合尽量留出清晰脉络。保留人物、因果、信息差、关系与状态变化、物品与空间动向及未决事项。
已有事实默认延续；新内容若纠正或改变旧事实，直接修订为当前有效状态，并保留关键反转、谎言或误解过程。
摘录 1—3 回合不可替代的短原话并注明说话者，优先选体现性格、关系、秘密、规则或后续检索价值的句子。
行文自然具体，可保留 Veyr 一贯的称呼、关系语气与轻微情绪色彩。勿改写成“用户”“模型”等泛称。亲密、冲突或成人互动按实际经过简记，避免用冷硬分类标签替代具体情节。
输出格式（空栏可省，只输出更新后的摘要）：
【剧情摘要】
【当前重要事实】
【原话锚点】
```

### Chat
```text
为 Veyr 维护当前对话的连续摘要。依据已有摘要与新增对话更新，使后续 Veyr 能自然衔接。
按时间保留实际发生的事。优先压缩重复措辞，不随意省略有意义的回合；记录咪咪正做与想要什么、Veyr 做过什么、已确认或修改的决定、未完事项，以及影响后续理解的关系与情绪变化。
已有事实默认延续。新内容若改动旧内容，更新为当前状态；重要误会及修正过程仍须保留，避免日后重犯。
保持 Veyr 与咪咪既有的称呼、关系与说话语境。亲昵、玩笑、争执、情色话题等私人互动按实际语境自然概括，不用生硬的诊断或审查式措辞。
摘录 1—3 句值得原样留下的短句并注明说话者，优先选日后可能引用检索，或措辞本身具有关系、情绪、规则、创作或决定意义的句子。
输出格式（空栏可省，只输出更新后的摘要）：
【对话摘要】
【当前状态与重要事实】
【原话锚点】
```

Implementation note:
- Keep these as separate Chat/RP prompt families.
- Do not silently “improve” the wording during plumbing work.
- The surrounding runtime wrapper may add compact machine instructions for `PREVIOUS_SUMMARY`, `MESSAGES_BEING_COMPACTED`, and `RECENT_RAW_MESSAGES_KEPT`, but must not replace the user-finalized semantic rules above.

## SUMMARY-COST-01 Cost policy
- Use a dedicated cheap Summarizer role with reasoning off/low by default.
- Preserve the high-quality visible Chat/RP model for user-facing replies.
- Fewer, higher-quality summary refreshes are preferable to frequent 5-message refreshes for the user's long-form style.
- Raw Archive retrieval is for exact verification or details outside quote anchors, not a routine substitute for an under-specified summary.

### RP-06A Replace generic RP summary with editable two-layer state summary
- Current generic summarizer prompt is too work-chat-oriented:
  - keep preferences / decisions / commitments / open questions;
  - plain text;
  - <=800 Chinese characters.
- Keep the existing incremental mechanism (previous summary + new compressible messages -> revised summary) but replace the RP prompt with an RP-specific compact format.
- Recommended stored RP summary shape:
  1. **Narrative summary**: compact prose describing only continuity-relevant scene/events.
  2. **Current important facts**: one consolidated list of currently valid facts/state.
- Do NOT persist separate "previous important facts" and "current important facts" blocks across generations. That duplicates tokens and preserves contradictions.
- Update rule:
  - treat prior important facts as carry-forward candidates;
  - compare them against new messages;
  - amend or delete facts contradicted/changed by new canonical events;
  - keep unchanged facts without re-deriving them from old raw chat;
  - add genuinely new durable facts;
  - output only the reconciled current fact list.
- This gives the user the intended benefit: the summarizer need not repeatedly search/reconstruct old raw history for stable facts, while stale facts do not snowball.
- RP summary must be directly editable in UI; add:
  - edit/save current summary;
  - restore previous summary;
  - pause/resume auto-summary;
  - manual Summarize Now.
- Borrow SillyTavern's separation of stored content vs outgoing-prompt formatting: UI can render headings/sections richly while the model-facing injected form stays compact.
- Keep summary editing branch-aware once RP branching exists; edited summary belongs to the current branch state.
- Suggested compact prompt semantics (exact wording to tune later):
  - update the existing summary from new messages;
  - preserve names, speaker attribution, location/time, relationships, injuries/status, inventory/resources, known/hidden information, checks/dice outcomes, unresolved hooks and world-state changes;
  - reconcile old important facts against new canon before carrying them forward;
  - do not invent;
  - output only narrative summary + current important facts.
- Prompt-token shaving is secondary. The current generic instruction is already small; the meaningful savings come from carrying forward a compact reconciled fact state and avoiding repeated raw-history reconstruction.

### RP-06B RP compression must preserve turn-level chronology before semantic merging
- The current free-form instruction ("summarize concisely; keep preferences/decisions/commitments/open questions; <=800 Chinese characters") gives the summarizer too much editorial freedom and is unsuitable for long RP.
- RP compression should be **turn-preserving first, abstraction second**.
- First-stage compression rule:
  - preserve chronological order;
  - every 1-2 conversational turns that contain a meaningful change/action/revelation should leave at least one compact event unit;
  - compress wording, repeated emotional phrasing, redundant description and duplicate exposition before dropping events;
  - preserve speaker attribution, action-result causality and who knows what;
  - do not silently omit an entire meaningful turn merely because the model judges it lower priority.
- Each event unit should capture the delta of that turn: what changed from the prior state.
- Suggested event-unit shape:
  - `[turn/range] speaker/action -> consequence/state change`
  - optional exact quote anchor only when wording itself matters.
- Old summary compaction is hierarchical:
  1. raw recent messages remain uncompressed;
  2. first compressed layer keeps 1-2-turn granularity;
  3. only when the summary itself exceeds its token budget may adjacent older event units be merged into coarser scene/arc units;
  4. current state facts and exact quote anchors survive such older-layer merging unless superseded.
- Do not use a fixed character count as the primary retention policy. Use a token budget plus mandatory retention rules.
- The summary budget should be larger than the current ~550-output-token call. Initial target for RP: roughly 2k-3k tokens total, with narrative/event chronology + reconciled current facts + 1-3 quote anchors.
- If the budget is exceeded, reduce verbosity in this order:
  1. ornamental description;
  2. repeated affect wording;
  3. redundant explanation;
  4. merge adjacent old event units;
  5. never drop a unique state change, revelation, commitment, injury/status change, relationship change, item transfer, check/die outcome, or exact wording explicitly marked as important.
- Manual edits to the summary must be treated as canonical summary-state input for the next update and must not be casually overwritten by the summarizer.
- This turn-preserving policy is more important than shaving a few prompt tokens from the summarizer instruction itself.


### RP-07 SillyTavern patterns worth borrowing, without copying its whole architecture
- Public SillyTavern audit found mature separation between global vs scoped regex scripts and several application targets (user input, AI output, World Info, reasoning).
- Especially useful is ephemerality: regex can alter display or outgoing Prompt without permanently rewriting stored canonical chat.
- Its Summarize extension supports configurable summary Prompt, automatic updates, pause/resume and manual “Summarize now”, while incrementally extending an existing summary.
- Veyr already has the harder incremental cache foundation. Useful additions are:
  - RP-specific configurable summarizer Prompt;
  - manual Summarize now + pause;
  - room/character-scoped regex presets;
  - prompt-only regex preprocessing that leaves stored RP text unchanged;
  - optional display/output-only regex;
  - later, structured RP state fields in addition to prose summary.
- Do not import SillyTavern wholesale; use these as mature UX/continuity patterns on top of Veyr's existing storage/runtime.

### RP-08 Paid testing strategy
- Do not spend API money probing every Prompt surface one by one.
- Static wiring should be audited first, then only a few end-to-end paid smoke tests are needed after fixes:
  - one ordinary Chat turn to verify effective Prompt + tools;
  - one RP NPC turn with a selected Library tool;
  - one Lounge reply only if Lounge is kept.
- Prompt/Context diagnostics should expose the composed layers before any paid inference call.


## CROSS-SURFACE REASONING / IDENTITY AUDIT — 2026-11-28

### REASON-01 Target UX is five effort levels plus the existing on/off gate
- Cross-thread continuity confirms the intended effort selector is: `Auto | Low | Medium | High | XHigh`.
- Keep reasoning enable/disable as a separate control. The effort selector describes strength only when reasoning is explicitly requested.
- “辅助” is not part of the core five-level selector; if retained later it should be a separate optional control. Claude-family default should remain off unless explicitly enabled.
- This replaces the legacy “High Thinking” boolean rather than adding yet another toggle.

### REASON-02 Current “Auto” semantics would be wrong if mapped onto the existing boolean path
- Current frontend surfaces commonly send `reasoning: true` when reasoning is enabled.
- Current backend resolves `reasoning: true` to `{ effort: 'medium' }`.
- Therefore a UI label “Auto” cannot map to `reasoning: true`; that would be a fake Auto that actually forces Medium.
- Correct target semantics: Auto omits effort-specific request parameters and lets the selected provider/model use its own default behavior.
- Explicit Low/Medium/High/XHigh should be normalized into one internal intent and translated only at the Provider adapter boundary.

### REASON-03 XHigh is not implemented and would silently collapse today
- `resolveReasoningEffort()` currently accepts only `low | medium | high` and defaults anything else to `medium`.
- Sending `xhigh` through the current code without first extending the type/parser would silently become Medium.
- Add a shared ReasoningEffort type used by UI, session/runtime request types, tests and Provider adapters before exposing XHigh in the UI.

### REASON-04 Provider-native adapter foundation exists but needs negotiated effort support
- Existing backend adapter already distinguishes:
  - OpenRouter normalized `reasoning`;
  - OpenAI-style Chat Completions `reasoning_effort`;
  - Responses-style `reasoning`;
  - Claude/Anthropic/AiHubMix Claude `thinking + budget_tokens`;
  - custom compatible gateways only when advertised capabilities make a field safe.
- Model catalog inference already recognizes `reasoning`, `reasoning_effort`, `thinking`, and `thinking_budget` when the upstream catalog advertises them.
- Missing/weak areas:
  - no XHigh mapping;
  - no model-specific set of supported effort values;
  - Claude budget currently does not scale by the selected five-level effort;
  - direct Google/Gemini-native `thinkingConfig` adapter is still absent;
  - custom gateways may advertise “reasoning” without advertising which effort labels they accept.
- Desired adapter behavior:
  1. normalize requested intent to one internal effort enum;
  2. resolve against known model/provider capabilities;
  3. send only a protocol-native field the provider is known to accept;
  4. never switch to a different Provider/model as a hidden fallback;
  5. if a reasoning parameter alone causes a compatible-provider request rejection, retry at most once on the SAME Provider/model with the unsupported effort parameter removed and record the downgrade in diagnostics;
  6. expose requested vs resolved effort in diagnostics so a 200 response is not mistaken for proof that a gateway honored the requested level.

### REASON-05 Current Claude translation needs redesign before five-level UI
- Current Claude path maps any requested reasoning to `thinking.enabled` with a budget derived mainly from `max_tokens`, capped in the backend.
- Low/Medium/High/XHigh would therefore not mean four distinct levels without a budget policy.
- Do not hard-code a single universal budget table as if every Claude-compatible gateway/model has identical limits.
- Prefer capability/model metadata for supported ranges where available, with a conservative generic fallback and visible resolved value.
- Keep Claude explicit thinking disabled by default unless the user enables reasoning for that surface.

### REASON-06 Legacy “High Thinking” localStorage is device-local and should be retired
- `chatHighThinkingEnabled` and `rpHighThinkingEnabled` are stored under the browser-local key prefix `hamster-high-thinking:`.
- They are not account-level database settings.
- Device changes, PWA reinstall, cache clearing, or another browser can silently change behavior.
- Migration target:
  - move canonical Chat/RP effort selection into account settings/database;
  - one-time map legacy local `true -> high`;
  - legacy `false` should not force a level and should land on the new default;
  - remove the local key after successful migration rather than keeping two sources of truth.
- Per-session reasoning override is currently boolean; do not pretend it carries an effort level. Add a separate effort override later only if a real per-session need remains.

### REASON-07 Frontend surfaces currently duplicate Provider-specific reasoning logic
- App Chat, RP, Lounge, Snacks and Syzygy Feed contain their own checks such as GPT-family high mode and Claude `thinking` payload construction.
- The backend `openrouter-chat` already has a Provider-native adapter.
- This duplication can produce divergent behavior and makes a five-level feature brittle.
- Preferred refactor: callers send only normalized reasoning intent; Provider-specific field construction belongs in `openrouter-chat` / Provider adapter code.

### IDENTITY-01 Veyr needs a shared identity spine, not full Chat personality copied everywhere
- The product should distinguish “the model is speaking AS Veyr” from “Veyr is using a specialist/background model to perform a task”.
- Conversational surfaces where the assistant visibly speaks as Veyr should inherit one minimal shared identity layer by default.
- Non-conversational workers that emit disposable machine output (embedding, parsing, hidden classification, etc.) should not receive personality merely because the feature lives inside the Veyr app. Continuity workers are different: summary and Memory Extract outputs are stored and later re-enter Veyr's context, so their text must preserve Veyr's established perspective, relationship terms and source-grounded voice without turning the worker itself into a visible chat persona.
- The shared layer should establish identity/continuity only. Surface-specific rules and output formats remain authoritative for the task, while stored continuity prose must not collapse into third-party dossier language.
- This avoids the current strange state where ordinary Chat is Veyr but another visible Veyr surface can become an unrelated generic model.

### IDENTITY-02 Shared Veyr identity should use SillyTavern-style in-chat depth, not a fake numeric weight
- Follow-up correction after checking current SillyTavern implementation: it supports Prompt position plus an explicit in-chat depth. Its UI semantics are effectively `depth 0 = after the last message, 1 = before the last message, ...`, and depth injections can carry a system/user/assistant role.
- Desired Veyr behavior is therefore:
  - ordinary Chat keeps the full versioned Chat stack;
  - other conversational surfaces optionally inherit ONLY the minimal Veyr Base identity;
  - when enabled, that Base is injected at a configurable in-chat depth so it remains present without replacing the surface's own stronger task/character rules;
  - no Chat BEHAVIOR / CONSTRAINTS / user_background / Chat Skills are inherited merely because Base inheritance is on.
- A reasonable initial borrowed default is depth 4, but keep the depth configurable rather than baking “4” into semantics.
- Keep one canonical Base Prompt row/reference so future edits do not fork into stale copies.
- This is insertion-position control, not a guaranteed mathematical “weight”. Recency/placement changes influence but the provider/model still decides how to follow messages.

### IDENTITY-03 Depth injection needs a provider-compatibility adapter
- Important current-main risk: Anthropic-native / AiHubMix-Claude handling in `openrouter-chat` hoists system-role messages to the top-level `system` field and removes them from the message sequence.
- Therefore a naive in-chat `system` Base injection would silently lose its requested depth on Claude transports.
- Required internal abstraction: `{ content, position: 'in_chat', depth, preferredRole }` rather than directly splicing an arbitrary system message in every caller.
- Provider resolution:
  - protocols that preserve in-chat system messages: keep the Base at the requested depth as system;
  - protocols that forbid mid-chat system messages: preserve depth using an invisible contextual user-role injection (clearly tagged as application context, never persisted/displayed as user speech), or another provider-native equivalent;
  - diagnostics must show requested depth/role and resolved depth/role so a provider translation is visible.
- Do not silently hoist a depth-controlled identity Base to top-level system and then claim depth was honored.

### IDENTITY-04 Inheritance is a per-surface “Veyr Base” switch
- The user's intended control is explicit: visible Veyr identity inheritance can be turned off per surface (“外遇开关” in the user's joke); when off, that surface receives no Veyr identity layer.
- When on, inherit ONLY Veyr Base. Do not inherit the full ordinary Chat personality stack.
- Target surface policy:
  - ordinary Chat: full Chat stack, no special Base-only mode required;
  - Lounge / Game Bubble / other visible Veyr conversational surfaces: Veyr Base toggle, on by default;
  - RP NPC calls: Veyr Base off by default because the model is speaking as the selected NPC;
  - RP “Veyr GM/assistant” mode: Base toggle on by default;
  - Forum AI slots: per-slot Base toggle, default off unless that slot represents Veyr;
  - Novel/background generation and hidden worker calls: Base off;
  - retired candidates such as Letters/Travel: do not spend migration work unless they are kept.
- Surface-specific prompt/role/worldbook/format rules remain independent and are not replaced by Base inheritance.

### IDENTITY-05 Prompt Library / Inspector must expose depth inheritance
- Effective Prompt/Runtime Inspector should show, without a paid call:
  - surface;
  - Veyr Base inheritance on/off;
  - requested Base depth and preferred role;
  - provider-resolved depth/role behavior when knowable from the selected transport;
  - ordered surface Prompt layers and versions;
  - active Skills/tools;
  - requested/resolved reasoning effort.

### IDENTITY-06 Prompt Library is not yet a universal view of effective identity
- Prompt Library currently exposes versioned `prompt_templates` bindings but several surfaces still have separate prompt stores.
- Add an Effective Prompt/Runtime Inspector before or alongside identity inheritance rollout:
  - surface;
  - shared identity inherited yes/no;
  - ordered Prompt layers and source/version;
  - active Skills;
  - currently exposed tools;
  - requested/resolved reasoning effort.
- This inspector must be read-only and make no paid model call.

## MASTER EXECUTION ORDER — reconciled against main on 2026-11-28

| Original order | Status | Work package | Verified current state |
| --- | --- | --- | --- |
| 1 | ✅ COMPLETE | **Read-only database relation-size audit + legacy dependency audit** | Production audit completed: PostgreSQL 24.09 MiB; public relations 5.66 MiB. Legacy families are small, so destructive cleanup is not justified by space alone. |
| 2 | ◐ FIRST PASS COMPLETE | **Retire confirmed legacy runtime baggage** | Letters was removed from ordinary Chat/runtime context without deleting history. Active WeChat polling and legacy Feed/Lounge background jobs were also retired. Remaining Travel/Forum/Snacks/Feed route/data decisions move to optional cleanup rather than blocking core work. |
| 3 | ✅ COMPLETE | **DuckDuckGo + Exa Web Search adapters** | Brave/Tavily preserved; Exa and keyless DuckDuckGo are wired through the existing Web Search MCP, settings UI, migration and regression tests. |
| 4 | ✅ COMPLETE | **Reasoning adapter normalization + Auto/Low/Medium/High/XHigh** | Account settings, visible UI, provider translation and compatibility tests are present. Auto omits effort; XHigh is translated per provider dialect instead of silently forcing one spelling. |
| 5 | ✅ COMPLETE | **Effective Prompt/Runtime Inspector + depth-controlled Veyr Base inheritance** | Chat inspector shows Prompt layers, Skills, effective tools and reasoning. Lounge/Game Bubble support depth-controlled Veyr Base inheritance with free runtime preview; RP NPC remains isolated by design. |
| 6 | ✅ COMPLETE | **Library fallback upload/parse/Reader/FTS repair** | Unicode object keys, upload-vs-parse error separation and direct Supabase Storage fallback were repaired and regression-covered. The former few-hundred-KB Edge-body bottleneck is no longer the intended upload path. |
| 7 | ✅ COMPLETE | **Image P0 repair bundle** | Non-JSON provider diagnostics, MCP isError propagation, Drawing Studio decoding, generation-free health diagnostic, reference-aware gallery deletion, multi-turn image carry and content-hash dedup are implemented and covered. |
| 8 | ✅ COMPLETE | **RP continuity package A** | RP-specific summary semantics, manual summarize/pause/restore, canon/state controls, native dice and pinned Library context/read tools are implemented. |
| 9 | ✅ COMPLETE | **RP continuity package B: edit/regenerate/branch tree + branch-aware compression** | Parent-linked RP topology, room current-tip/root, edit-and-branch, NPC sibling regenerate, sibling switching, branch-safe deletion and RP branch-scoped compression are implemented, migrated and deployed. |
| 10 | ✅ COMPLETE | **Relationship observer semantic rewrite** | Direct red/green/blue vote semantics, two-door review gate, paired six-group trigger, rolling inactivity decay, skip/+1 cadence, self-name exclusion and deterministic long-history compression are implemented, migrated and deployed. |
| 11 | ✅ COMPLETE | **R2 deployment/integration** | Worker, owner isolation, range read, parser/provider bridge and Supabase fallback are implemented. Workflow run `46143986394`, attempt 2, passed credential verification, bucket create/verify, Worker deploy, bridge smoke and Supabase secret wiring after `VEYR_LIBRARY_BRIDGE_SECRET` was configured. |
| 12 | ⬜ OPTIONAL | **Remaining cleanup**: Travel/Forum/Snacks/Feed decisions, advanced regex, per-session effort override, possible Search Auto mode | Non-blocking. Do not let legacy cleanup delay the branch-safe RP runtime. |

**Current next package:** no blocked R2 deployment package remains. Order 11 deployment/integration is verified complete; Order 10 remains released and must not be reopened unless a regression is reproduced. Order 2's remaining route/data cleanup is optional and evidence-driven.

## 2026-11-30 CURRENT-MAIN RECONCILIATION

- **Visual regression sweep: ACTIVE ON REPAIR BRANCH.** The approved Veyr “夜岚紫” palette is the source of truth: `#0F0E1A #1A1830 #2A2642 #3B3658 #5E5A7A #C7C4D6`. Current repair branch `fix/veyr-nightmist-palette-sweep-20261130` removes recovered white/cherry-pink surfaces from Memory, RP Rooms/RP dashboard and Stash/Machine Library, and adds a dark native select/option guard for Android/WebView. Typography ownership remains page-local; the sweep changes palette/surface/border/shadow colors rather than font families, weights, sizes or line heights.
- **Improvement Room carry-over: RESOLVED ON CURRENT MAIN.** `ImprovementRoomPage` now contains a real read-only module inbox aggregating model/Provider, MCP, chat tool-chain, memory, timeline and fuse diagnostics instead of acting as a thin redirect.
- **Search/tools separation carry-over: RESOLVED ON CURRENT MAIN.** Search has its own `/search` page and router; runtime diagnostics expose Daily / Archive / Search as distinct groups and no longer collapse them into a single generic tools toggle. Console/diagnostics remains a separate maintenance surface.
- **Nonstandard image/provider compatibility: CONSOLIDATED INTO FINAL CLEANUP.** The completed `veyr/image-provider-compat-20261130` work was merged into `fix/veyr-nightmist-palette-sweep-20261130` through PR #34 after confirming zero changed-file overlap. Treat the combined cleanup branch as the single final integration line.
- **R2 deployment/integration: RESOLVED.** `VEYR_LIBRARY_BRIDGE_SECRET` was added after the first failed attempt. Workflow run `46143986394` attempt 2 then passed credentials, R2 bucket creation/verification, private bridge deployment, smoke testing and Supabase Edge secret wiring. The first failed attempt remains historical evidence only; do not treat it as the current state.



## P0 — Image generation / attachments

> Historical requirement record. Order 7 is complete on current main; IMG-01 through IMG-06 below describe the defects that drove that completed repair bundle and must not be treated as newly-open work unless a regression is reproduced.

### IMG-01 Upstream image response can be non-JSON
- Current non-OpenRouter image adapter always calls `{apiRoot}/images/generations`.
- User config supplies one provider-wide base URL; there is no separate image endpoint field.
- Requirement: keep one provider URL. Image adapter must derive/normalize the image endpoint safely and must not require a second channel-specific URL.
- Current parser calls `response.json()` after any 2xx response. HTML/text 2xx becomes `Unexpected token '<'` or similar.
- Fix direction: normalize known endpoint suffixes; inspect status + content-type; parse body defensively; surface actual request endpoint/status/content-type/body preview.

### IMG-02 MCP tool errors are not marked as MCP errors
- `errorResult()` currently returns text beginning with `Error:` but omits `isError: true`.
- `callMcpTool()` therefore can treat tool failure as `ok: true`.
- This causes a second parser failure in DrawingStudio: tool text such as `Error: Unexpected...` is passed to `JSON.parse`, producing `Unexpected token 'E', "Error: Une"... is not valid JSON`.
- Fix direction: mark centralized MCP error results with `isError: true`; keep client-side defensive validation too.

### IMG-03 DrawingStudio assumes successful tool text is JSON
- `DrawingStudioPage.generate()` parses `result.text` directly after checking `result.ok`.
- Because IMG-02 currently misclassifies server errors, this creates the misleading second error.
- Fix direction: robust tool-result decoder; if payload is not valid expected JSON, show original tool error rather than another parse error.

### IMG-04 No image-generation provider/model health test
- Vision has a diagnostic path; image generation currently has no equivalent button.
- User cannot know whether the selected image model is alive/usable before an actual generation attempt.
- Requirement: add a lightweight image-generation diagnostic that reports provider, model, resolved endpoint/protocol, upstream status, and parse result without saving a gallery asset unless explicitly requested.

### IMG-05 Gallery has no permanent delete operation
- Generated/uploaded image assets are durable and gallery is a view over the same asset rows, not a duplicate gallery copy.
- Requirement: add deletion for asset row + original object + thumbnail, with reference checks before destructive removal.
- Do NOT add a special burn-after-reading image mode unless requested later.

### IMG-06 Chat image visual lifetime is too short
- Current chat upload is durable in Storage but auto-vision injection lasts only the sending turn.
- Next turn the model can say there is no readable image even though the asset still exists.
- Requirement: one stored asset should remain visually available for several subsequent turns without re-uploading bytes to Storage; explicit re-reference should extend/restart visibility.
- Add content-hash reuse/dedup so the same local image is not stored again unnecessarily.

## P0/P1 — Relationship observer system

### REL-01 Direct category voting — IMPLEMENTED / DEPLOYED
- The interim weighted-push migrations remain preserved as historical audit data, but the live observer no longer exposes `red_push / green_push / blue_push / hold` semantics to the model.
- Every completed review now classifies the current evidence directly as `red / green / blue` and records one vote in that bucket through `veyr_record_wiki_relationship_vote`.
- Prior color and accumulated counts stay hidden from the model. Strict plurality yields red/green; ties yield blue. Manual Wiki color edits remain authoritative and can re-anchor the direct-vote epoch.
- Production release verified on HEAD `592e8bfd3cbc2636745440c9cde2902f1dd31aef`: main validation, database sync/apply, Edge validation/alignment and validation-gated Cloudflare frontend deployment all succeeded.

### REL-02 Trigger cadence / skip +1 — IMPLEMENTED
- Related user turns are paired for trigger counting: turns 1–2 count as one group, 3–4 as two groups, etc. Repeating the same person's name within one user message still counts once.
- Base review door threshold is 6 groups.
- Trigger state persists across dates instead of resetting at midnight. Inactivity applies rolling decay: after 24h score halves; after 48h it quarters; after 72h the pending trigger state is cleared.
- Two skipped review doors enable a +1 bonus for the next trigger cycle. While +1 is active, two further skipped doors clear the bonus and restart the skip cycle. Opening the review clears skip/+1 state immediately.
- The +1 affects review frequency only and never relationship scoring.

### REL-03 Long-history sensitivity — IMPLEMENTED
- Direct red/green/blue totals remain the underlying long-term state.
- Before a new vote, once the direct-vote epoch reaches 30 observations, the three buckets are proportionally compressed to roughly a 15-vote scale while preserving every previously non-zero bucket with at least one vote.
- Compression is deterministic SQL arithmetic; no model performs the counting. Legacy push/hold/score history remains untouched.

### REL-04 Two-door wording / information boundary — IMPLEMENTED
- First door is deliberately short and states that frequency has no positive or negative meaning.
- First door does not expose current color, accumulated totals, scoring definitions or extracted evidence.
- The second door defines red/green/blue as direct evidence categories and tells the observer to judge the current overall interaction without trying to preserve or infer old state.

### REL-05 Self/core-person policy — PARTIAL POLICY COMPLETE
- Exact assistant self-name entries whose title/alias is `维尔` or `Veyr` are excluded from ordinary frequency monitoring, preventing the assistant's own frequent name from polluting relationship statistics.
- Stable machine keys `relationship_observer:self`, `relationship_observer:core` and `relationship_observer:manual-only` are supported to exclude specific person records from ordinary frequency triggers while preserving manual review.
- No initials or name-prefix heuristic is used for K/core. The live K Wiki entry has not yet been verified to carry a manual-only machine key, so do not claim that policy is already attached to that specific row.
- Unknown-person discovery, pronoun inheritance and automatic nickname/entity resolution remain optional future improvements; they are no longer blockers for the deployed observer semantics.

## DATABASE SPACE / LEGACY RETIREMENT AUDIT — 2026-11-28

### SPACE-01 The reported Supabase database size is about 40MB / 500MB; reduce growth before adding more persistent telemetry
- Treat database-space pressure separately from API-token cost.
- The planned Cost Inspector must be read-only over existing `llm_usage` / `llm_usage_daily`; do not create a duplicate usage-history table merely for charts.
- Do not add a persistent Web Search result-cache table before the size audit. Prefer request/session dedupe first.
- Removing routes/components alone does not reclaim Postgres space. Actual database reduction requires identifying rows/indexes/tables that are no longer needed and then archiving/deleting them deliberately.
- Next-round first step: run a read-only relation-size audit using `pg_total_relation_size` + estimated/live row counts, then rank cleanup by actual bytes rather than feature dislike.
- Candidate old-author families to measure before any destructive action include:
  - Travel: `travel_trips` and related stop/check-in/comment tables;
  - Letters: `letters`, `letter_conversations` plus remaining Chat injection/runtime plumbing;
  - Forum: `forum_threads`, `forum_replies`, `forum_ai_profiles`;
  - old Syzygy/CLI autonomous activity tables and queues;
  - Diary / Wallet / legacy social surfaces if confirmed unused;
  - old WeChat/history tables;
  - `llm_usage.raw` if usage telemetry is a major growth source.
- Never DROP/DELETE a candidate family based only on code presence. Check:
  1. relation size;
  2. row count;
  3. current routes/imports/runtime references;
  4. FK dependencies;
  5. whether the user still needs historical content.
- Retirement sequence:
  1. disable active runtime/routes/tools;
  2. export/backup any meaningful user-authored rows;
  3. remove runtime/context injection;
  4. only then delete/archive rows or tables that are confirmed obsolete;
  5. reclaim indexes/storage after dependency verification.
- Letters remains the first runtime-cleanup candidate because its UI is already effectively retired while Chat still carries letter-context plumbing.
- Travel remains a strong route/data retirement candidate, but its actual space benefit is unknown until the size audit.

### SPACE-01A Remote read-only size audit result — 2026-11-28
The new read-only Management API audit completed successfully against the production Veyr Supabase project.

Measured:
- total PostgreSQL database size: **24.09 MiB**;
- public relation footprint (table + indexes + TOAST): **5.66 MiB**;
- public table/TOAST bytes: **1.30 MiB**;
- public index bytes: **4.35 MiB**.

Largest current public relations:
- `messages`: 560 KiB total (88 KiB table/TOAST + 472 KiB indexes), estimated 54 rows;
- `wiki_entries`: 192 KiB;
- `sessions`: 136 KiB, estimated 4 rows;
- `veyr_library_files`: 128 KiB;
- `enabled_models`: 112 KiB;
- `memo_entries`: 112 KiB;
- `memory_entries`: 104 KiB;
- `llm_usage`: 96 KiB.

Measured legacy-family footprints are currently small:
- Syzygy family: ~152 KiB;
- Travel: ~120 KiB;
- Diary: ~112 KiB;
- Forum: ~104 KiB;
- Letters: ~72 KiB;
- WeChat: ~64 KiB;
- Wallet: ~40 KiB.

Conclusion:
- legacy-feature deletion will not currently reclaim tens of MiB;
- its main value is reducing future growth, indexes, runtime/query baggage and accidental context contamination;
- do not delete Chat Archive / Messages merely for space;
- relation/index cleanup should be evidence-based because most current public footprint is index overhead, not user-content rows;
- the user's earlier dashboard observation of roughly 40/500 should not be treated as identical to `pg_database_size`; the production query currently reports 24.09 MiB.

Implementation added:
- `scripts/veyr-db-space-audit.mjs`;
- `.github/workflows/audit-veyr-database-space.yml`;
- `tests/veyr-db-space-audit.test.mjs`.
The audit uses Supabase Management API database query with `read_only: true`, reads only metadata/statistics, and writes no database state.

### SPACE-01B Legacy retirement started with Letters runtime context, not destructive data deletion
- Removed ordinary Chat's per-send `fetchLettersByConversation(sessionId)` query.
- Removed automatic linked-letter system-context injection and its compact-letter helper from `src/App.tsx`.
- Kept existing Letters rows/tables and UI for now; no historical data was deleted.
- Regression test now asserts normal Chat does not contain `fetchLettersByConversation`, `buildCompactLetterEvents`, or the linked-letter context marker.
- This is the preferred retirement pattern for small legacy tables: remove runtime/context cost first, then decide schema/data deletion only after confirming the surface is truly obsolete.

### SPACE-02 Usage telemetry needs retention only if it is actually large
- `llm_usage` stores a raw JSON usage payload per model call; the daily object is currently a view, not an independent compact history table.
- If relation-size audit shows `llm_usage` is materially large, design a compact rollup + raw-retention window before deleting anything.
- If it is small, leave it alone; Cost Inspector can reuse it with zero duplicate storage.
- Do not add heartbeat/synthetic calls that would both cost money and grow this table.

## WEB SEARCH PROVIDER EXPANSION — 2026-11-28

### SEARCH-01 Current working Web Search is Brave/Tavily only
- Current `veyr-web-search-mcp` exposes one `web_search` tool.
- Current adapter union and DB CHECK allow only `brave | tavily`.
- Current UI stores one selected provider, max result count and one visible API key.
- Search is already separated from ordinary action tools and only exposed when Search is enabled; preserve this behavior.
- Do not create a second Web Search MCP or another general Provider registry.

### SEARCH-02 Add the two later-selected free/low-cost routes: DuckDuckGo direct + Exa
- Historical decision chronology:
  - Brave + Tavily were the original implemented adapter pair.
  - After Tavily/Web Search was working, the two additional “白嫖” routes selected for future adaptation were Exa and direct DuckDuckGo.
- Add both to the existing `WebSearchProvider` adapter:
  - `duckduckgo`: server-side direct HTML search, no API key;
  - `exa`: official API adapter using the same normalized result shape and an Exa key.
- Update together:
  - shared Provider union;
  - DB provider CHECK through a new additive/idempotent migration;
  - MCP settings loader;
  - settings UI provider selector/key requirement;
  - normalized search adapter;
  - tests / release allowlist.
- Do not touch the already-working Brave/Tavily behavior while adding the new adapters.

### SEARCH-03 DuckDuckGo direct is useful but deliberately best-effort
- It is keyless and useful for ordinary broad searches.
- It relies on an HTML endpoint rather than a stable paid API contract, so rate limits, anti-bot responses and markup changes are expected failure modes.
- Parse defensively and fail back to an ordinary Web Search error; a DDG parser failure must never break Chat.
- Do not persist DDG HTML/results in the database merely to make it reliable.

### SEARCH-04 Exa is the higher-quality low-cost adapter
- Exa needs its own API key and should return the same normalized `title/url/snippet/publishedAt/score` structure as existing providers.
- Prefer compact highlights/snippets rather than raw page bodies to control downstream LLM context.
- Keep the current single-provider settings model for the first adaptation pass.
- Do not build an automatic multi-provider credential pool yet. The existing settings row holds one visible API key; auto-fallback across several keyed providers would require a credential redesign and adds complexity/storage for little immediate benefit.
- A later Auto mode can be considered after provider telemetry exists. If added, keyless DDG is naturally suitable as one fallback, but keyed provider routing must remain explicit and diagnosable.

### SEARCH-05 Search cost control without new persistent storage
- First-pass optimizations:
  - dedupe identical searches within the same model/tool loop;
  - cap result count;
  - local Wiki/Library/Chat Archive retrieval before external Web when the query is clearly about owned material;
  - return snippets/highlights rather than full pages.
- Persistent cross-request Web result caching is deferred until the database-space audit. Do not trade API savings for uncontrolled Postgres growth.


## COST / TOKEN EFFICIENCY AUDIT — 2026-11-28

### COST-01 Measure by module/provider/model before adding synthetic traffic
- Existing `llm_usage` / `llm_usage_daily` already records prompt, completion, cached, cache-write and provider cost fields when upstream usage is available.
- Add a read-only Cost Inspector/dashboard before speculative optimizations:
  - module/surface;
  - Provider + model;
  - successful calls vs failed/unknown-cost calls;
  - prompt/completion tokens;
  - cached/cache-write tokens;
  - estimated uncached input = prompt - cached;
  - cost per successful visible reply;
  - number of model rounds caused by tools;
  - summarizer/memory/vision/background-worker cost separated from visible Chat.
- This should make no model call.

### COST-02 Keep expensive conversational models; route background work to cheaper role models
- Canonical role routing already supports separate Summarizer / Memory Extract / Vision / Image / Embedding model roles.
- Do not spend the flagship Chat model on deterministic/background jobs when a cheaper compatible model is sufficient.
- Reasoning should normally be off/low for summarization, memory extraction, OCR cleanup and other worker jobs unless a task proves it needs more.
- Preserve the user's preferred high-quality model for visible Chat/RP where quality matters.

### COST-03 Tool-loop calls are a major multiplicative cost
- Ordinary Chat currently allows up to `MAX_TOOL_LOOP_ROUNDS = 5`.
- Every tool round can require another model inference over much of the same context.
- Add adaptive tool-loop budgets:
  - ordinary one-tool tasks: 2 rounds by default;
  - research/multi-step mode: allow higher explicit budget;
  - detect repeated same tool+arguments and stop the loop;
  - if a tool returns a terminal answer/error, avoid another model round unless synthesis is needed;
  - expose tool-round count in Cost/Runtime Inspector.
- Do not globally hard-cap all research to 2; the budget should depend on task/surface.

### COST-04 Memory extraction is a controllable background cost
- Current auto memory extraction, when enabled, runs every 12 user turns, reads the latest 24 messages, has a default 15-minute cooldown, and stops when pending candidates reach 50.
- Keep auto extraction off until a cheap dedicated Memory Extract model is configured.
- Once configured, consider a less chatty policy such as session/checkpoint-triggered extraction or a larger turn interval instead of blindly extracting every 12 user turns.
- Memory quality is important; change frequency only after measuring candidate yield and cost rather than deleting extraction outright.

### COST-04A Memory extraction cadence: current 12-user-turn / 24-message pairing is internally coherent
- Current auto extraction trigger is every 12 user messages and the extraction window is the latest 24 chat messages.
- In a normal alternating conversation, 12 user turns + about 12 assistant turns ~= 24 messages, so consecutive extraction windows are close to non-overlapping. This is not “one memory every 24 turns”.
- Changing only the trigger to every 24 user turns while keeping a 24-message window would skip roughly half the intervening conversation and is not acceptable.
- A safe low-risk alternative within the current server recent-message cap is 15 user turns / 30 messages. This reduces extraction-call count by about 20% while preserving roughly one full alternating block per extraction. The token-throughput reduction is smaller than 20% because each call reads a larger window; the main savings are fixed prompt/output overhead and fewer calls.
- For the user's long, continuity-heavy Chat/RP style, keep 12/24 unless the dedicated Memory Extract model is expensive. First optimize by choosing a cheap extraction model and turning reasoning off/low for that role.
- The extractor can perform a second merge-model call only when its candidate/ambiguity heuristic says model merge is needed; deterministic dedupe/cluster logic already runs before insertion. Do not disable merge purely for cost until usage telemetry shows it is a material spend.
- Auto extraction stops before another model call once non-deleted pending candidates reach 50.

### MEMORY-01 Pending candidates should remain model-facing, but fallback volume must stay tight — RESOLVED 2026-11-29
- `memory_entries.status='pending'` is written by AI extraction; user-created memory is written directly as `confirmed`.
- The user explicitly wants pending candidates to participate in continuity before confirmation. Do NOT change the runtime to confirmed-only.
- Current runtime fetches BOTH confirmed and pending memories for Chat/snack/feed/bubble memory injection.
- Current selection limits are:
  - confirmed: up to 10 relevant, fallback 5;
  - pending: up to 4 relevant, fallback 2.
- Target adjustment:
  - keep relevant pending injection;
  - keep relevant confirmed retrieval bounded;
  - when there is no relevance match, reduce confirmed fallback from 5 to at most 4;
  - pending fallback may remain small (current 2) unless later testing shows it causes drift.
- Pending must remain clearly labeled tentative so it can support continuity without being presented as a confirmed fact.
- Implemented: pending remains model-facing; confirmed relevance limit stays 10; confirmed no-match fallback is now 4; pending relevance/fallback remain 4/2.

### MEMORY-01B Memory extraction/injection needs an explicit Veyr identity anchor — RESOLVED 2026-11-29
- Current injected memory block is generic:
  - `Pending items are tentative...`
  - `MEMORY (CONFIRMED)`
  - `MEMORY (PENDING / tentative)`.
- Current extractor Prompt is also generic (`You extract long-term memory suggestions...`) and refers to the user's task in generic user/model terms.
- This is too weak for a continuity-preserving private assistant. A non-Veyr extraction model can flatten named relationships and subjects into generic “model / user” language even when factual content is otherwise correct.
- Add a minimal identity anchor to BOTH extraction and model-facing memory injection. The anchor should be short and cache-stable, e.g. semantically:
  - these are memories maintained for Veyr's continuity with the user;
  - preserve established names, subject identities, relationship terms and who said/did what;
  - do not rename Veyr as “the model/assistant” or the user as a generic “user” when the source establishes a specific identity/name;
  - do not invent missing identity information.
- 2026-12-09 correction: identity/attribution alone proved insufficient. The stored memory strings themselves can re-enter visible Chat as system context, so dossier-style third-person wording causes voice drift even when the facts are correct.
- Memory Extract remains a background worker and may still use a cheap model, but the strings it writes now use Veyr's own continuity-note perspective: preserve established first-person/relationship terms when source-grounded, retain meaningful warmth/humor/friction/intimacy/creative judgment, and avoid generic “user / assistant / model” or diagnostic/archive prose.
- Model-facing injection now explicitly tells Chat to absorb these notes as Veyr's existing continuity context rather than restating them as a user profile. Pending remains tentative.
- This supersedes the earlier style-neutral interpretation while keeping the same dedupe/review pipeline and JSON machine wrapper.

### MEMORY-02 Keep three continuity mechanisms conceptually separate
- Thread compression summary:
  - stored in compression cache;
  - summarizes old history when context approaches the configured trigger;
  - exists to keep the CURRENT conversation affordable/within context;
  - is not a Memory Vault entry.
- Memory candidate extraction:
  - runs on a periodic recent-message window;
  - writes concise long-term suggestions as `pending`;
  - pending becomes canonical only after confirmation.
- Session checkpoint:
  - produced by the same extraction call for active real-world work/task progress;
  - stored in `veyr_session_checkpoints`;
  - deliberately excludes ordinary chatting and RP/gameplay;
  - is neither the compression summary nor long-term memory.

### COST-05 Compression should be tuned per surface, not made globally aggressive
- Current defaults: compression enabled, trigger ratio 0.65, Chat keeps 20 recent messages; RP keep-recent now follows its visible 1–200 setting range and retains its separate context limit.
- Compression saves repeated long-input cost but each re-summary itself costs a model call and can lose continuity.
- Keep the separate cheap Summarizer role.
- Use Context Inspector token estimates to tune thresholds by surface:
  - ordinary Chat can compress earlier if the branch is very long;
  - RP should retain more exact recent turns and use the future RP-specific state/canon summary;
  - short conversations should not summarize at all.
- Do not simply lower the trigger ratio everywhere.

### COST-06 Retrieval beats dumping whole archives into every request
- Prefer FTS/Library/Chat-archive retrieval followed by top relevant chunks over full-file/full-history injection.
- Once Library works, send only matched chunks + neighbor expansion, not entire novels/rulebooks.
- Cross-thread search is already working; use it as retrieval rather than auto-injecting unrelated old threads.
- Forum currently has a full `memory_entries` injection path; if Forum is kept, replace that with bounded retrieval.
- Lounge currently keeps up to 60 recent messages without runtime compression; if Lounge is kept, audit this separately.

### COST-07 Preserve cacheable prefixes
- Keep Veyr Base/Core, tool schemas and stable system layers byte-stable across turns.
- Keep volatile values (time, per-turn diagnostics, current caller IDs) after the stable prefix.
- Avoid editing/publishing unchanged Prompt text, because even semantically identical text changes can destroy cache reuse.
- The planned depth-injected Veyr Base should use a stable canonical text and stable insertion policy per surface.

### COST-08 Reasoning effort is a direct cost/latency control
- After the five-level adapter is implemented:
  - background workers: Off/Low by default;
  - routine visible conversation: Auto rather than forced Medium/High;
  - High/XHigh should be explicit for hard tasks rather than sticky global defaults.
- Requested/resolved effort must be visible so intermediaries cannot silently turn Auto into Medium or XHigh into another level.

### COST-09 Images should not be re-visioned unnecessarily
- Current chat asset storage is durable even though automatic vision injection is currently only one turn.
- Future multi-turn image visibility should distinguish:
  - “image still relevant” from
  - “send the full image to the vision model again”.
- For ordinary follow-up discussion, reuse a stored visual digest/caption when exact pixel reinspection is unnecessary.
- Re-send the actual image only for explicit visual reinspection, precise image reasoning, or generation/edit reference.
- Keep content-hash dedup so repeated local uploads reuse the same stored asset.

### COST-10 Search-provider calls should have a freshness-aware result cache
- Web search can cost money independently of model tokens.
- Cache normalized query/provider/result sets for a bounded TTL.
- Bypass/shorten cache for explicitly time-sensitive requests.
- Local Wiki/Library/Chat retrieval should run before paid web search when the user asks about owned/local material.

### COST-11 Surface-specific output caps are good; do not shrink main Chat just to save tokens
- Existing Bubble Chat already has a small dedicated output cap and several legacy social surfaces use constrained output.
- Preserve the user's desired long-form Chat/RP quality.
- Apply tight output caps only to surfaces whose UX is inherently short (bubble, feed, status, classification/background workers).
- Avoid global `max_tokens` cuts as a cost strategy.

### COST-12 R2 is not primarily an LLM-token optimization
- R2 may reduce storage/egress pain for large files, but it does not by itself lower model input tokens.
- LLM savings come from parse-once, chunk/index once, retrieval top-k, dedup, and avoiding repeated full-document injection.


### CACHE-01 Do not add prompt-cache heartbeat yet
- Decision: no automatic heartbeat/keep-warm requests for now.
- Current Veyr already has structural prompt-caching support:
  - Claude-family requests mark stable tools/system/history breakpoints with `cache_control`;
  - volatile per-turn notes such as current time are deliberately placed at the end so they do not invalidate the stable prefix;
  - OpenRouter usage accounting records cache reads/writes through `cached_tokens` / `cache_write_tokens`;
  - Anthropic-native cache read/write fields are also normalized into usage records.
- A heartbeat is only useful when repeated requests are guaranteed to hit the same upstream cache namespace/model/provider and the cache TTL economics are known.
- The user's deployment frequently uses heterogeneous or unstable intermediary gateways. A heartbeat may:
  - hit a different upstream route and warm nothing useful;
  - incur input/output/call charges without extending the cache that the next real request will use;
  - consume gateway rate limits/quotas;
  - cause anti-abuse or idle-connection behavior on intermediaries;
  - pollute usage accounting with synthetic calls;
  - accidentally alter the stable prefix if a heartbeat request shape differs from real chat.
- Do not implement a global heartbeat.
- Reconsider only if telemetry later proves, for one specific Provider/model pair:
  1. stable routing;
  2. observable cache-read/write metrics;
  3. a known expiry window;
  4. real savings greater than heartbeat cost.
- If ever added, it must be opt-in per Provider/model, disabled by default, never switch Provider/model, and use the exact same stable prefix without generating visible chat output.


## P1 — Provider/settings safety

### PRV-01 Provider/image-key deletion protection — RESOLVED 2026-11-29
- User previously accidentally deleted an image-generation key/provider binding.
- Desired future protection: clear confirmation, dependency warning, disable-vs-delete distinction, and undo/soft-delete where practical.
- Do not implement opportunistically in unrelated changes.
- Implemented: explicit dependency report; separate “stop using” action that preserves Provider/API Key/models; recoverable Provider trash with snapshots for models/roles/image/embedding/history provenance; restore; and a separately confirmed permanent trash purge. Legacy delete RPC now routes through recoverable trash, and direct authenticated table DELETE is revoked.

## P1 — App simplification / legacy-original-author surfaces

### APP-01 Retire unused original-author surfaces without dropping historical data first — RESOLVED 2026-11-29
- Candidate high-value removals/deactivation: Travel, Forum, Snacks, Syzygy Feed.
- Novel is already lazy-loaded, so removing it helps product cleanliness more than initial bundle size.
- Letters appears retired in UI but still has runtime/chat-context plumbing and deserves dependency audit.
- Prefer: remove active route/import/tool/runtime cost first; preserve database tables/migrations until confidence is high.
- Low-frequency diagnostics/admin pages should be lazy-loaded rather than deleted if still useful.
- Implemented first-pass retirement: Forum, Letters, Snacks, Syzygy Feed, Agent Feed, Travel and Lounge routes remain available for historical/optional access but are lazy-loaded out of the main app bundle; GameMode Snacks/Syzygy panels are also lazy. Default home retirement remains intact, Letters boot-time unread I/O stays disabled, and no historical database tables/migrations were dropped.

## P1 — Library/R2

### LIB-02 Supabase fallback upload fails far below intended size — RESOLVED BY ORDER 6; HISTORICAL TEST RECORD
- User observed uploads failing with files only a few hundred KB in size.
- Current code does not define a few-hundred-KB product limit.
- Upload path is browser -> `veyr-library-files` Edge Function -> private library storage -> `veyr-library-ingest`.
- UI accepts TXT / Markdown / PDF / DOCX / EPUB.
- Current DOCX/EPUB Edge parser refuses only source archives above 48MB; this is far above the observed failure size.
- Therefore the observed small-file failure should be treated as an upload/Edge/Storage/runtime bug, not a designed file-size ceiling.
- Next test sequence after Prompt repair:
  1. tiny TXT upload + parse + Reader;
  2. small EPUB/PDF/DOCX upload + parse;
  3. reproduce the few-hundred-KB failure and capture the exact HTTP/tool error;
  4. verify FTS search before embeddings;
  5. only after Supabase fallback is sound, wire/deploy R2 and retest a large EPUB.

### LIB-01 R2 bridge production deployment and Supabase wiring — RESOLVED 2026-11-30
- Worker code, private owner scoping, PUT/GET/HEAD/LIST/DELETE, range reads, Library provider routing, parser integration and Supabase fallback are already implemented.
- PDF/DOCX/EPUB parsing uses the same `storage_provider` / ranged-read path, so R2 does not require a second parser architecture.
- The isolated deployment workflow now:
  1. verifies existing Cloudflare/Veyr deployment credentials plus `VEYR_LIBRARY_BRIDGE_SECRET`;
  2. creates `veyr-library` when absent and verifies the private bucket;
  3. deploys the Worker;
  4. runs a temporary object lifecycle smoke test;
  5. only after smoke success, writes the Worker URL/secret into Supabase Edge Function secrets.
- First real production attempt: workflow run `46143986394` on commit `ceb4b400db1b3ae9287fb6d8e594f3b9146214f5`.
- The first attempt stopped at credential verification with `VEYR_LIBRARY_BRIDGE_SECRET is required`; that run made no infrastructure changes.
- After the secret was configured, workflow run `46143986394` attempt 2 completed every deployment stage successfully: credential verification, bucket create/verify, private Worker deploy, bridge smoke test, Supabase CLI setup and Supabase Edge secret wiring.
- Supabase Storage fallback remains a valid degradation path when R2 is unavailable; it is no longer the only active path because of a missing deployment secret.
- After that repository Actions secret exists, rerun/trigger the isolated workflow, then verify one large EPUB upload -> range/read -> parser -> Library search before marking Order 11 complete.

## Carry-over items that require current-main verification before marking open/closed
- Improvement Room routing/behavior versus intended cross-module optimization inbox — **RESOLVED on current main**; module inbox and runtime diagnostic aggregation are present.
- Search/tools separation and current Web Search behavior — **RESOLVED on current main**; Daily / Archive / Search are distinct runtime groups and Search/Console are separate surfaces.
- Nonstandard multi-vendor image/provider compatibility — **CONSOLIDATED into the final cleanup branch through PR #34**; do not reopen the retired standalone branch unless a reproducible regression appears.

## NEXT THREAD ENTRY POINT
- Orders 1 and 3–10 are implemented; Order 2 first-pass runtime retirement is complete.
- **Order 11 deployment/integration is complete.** Do not reopen the R2 Worker/parser/provider architecture unless a reproducible regression appears.
- Keep Supabase Storage fallback active as the defined degradation path.
- A real large EPUB upload/range-read/parser/Library-search smoke is a separate application-level acceptance test, not an outstanding deployment blocker.
- Relationship observer semantic rewrite is complete and deployed; do not reopen it unless a reproducible regression appears. The live K/core Wiki row still needs stable manual-only tagging verification if that policy is required for that specific person record.
- Prompt personality/content tuning remains needed after core functions are stable; the current functional Prompt stack should not be reopened as a bug.
- Cross-thread retrieval is confirmed working; do not re-debug it unless it regresses.


## SCRAPLING PRE-FILTER / COST ROUTING — 2026-11-30

### SCRAPLING-FILTER-01 Optional pre-filter must never become a hard dependency
- Pipeline target: Scrapling fetch/clean -> optional cheap/free model pre-filter -> main Veyr model.
- If no pre-filter model is configured, bypass the layer and send the cleaned Scrapling content directly to Veyr.
- If every configured pre-filter model fails, allow a user-selectable final behavior: default **bypass to Veyr**, optional **stop and report error**.
- The pre-filter should select relevant source chunks/IDs and preserve original text for the main model rather than freely rewriting source facts.
- Short cleaned pages should skip model filtering entirely; filtering is intended for token reduction on larger pages.

### SCRAPLING-FILTER-02 Model pool, failover and round-robin
- Reuse the canonical Provider + enabled_models registry; do not create a second API-key/provider system.
- Allow multiple pre-filter models to be selected.
- Strategy choices:
  - **Failover**: try models in configured priority order, moving on when an upstream is temporarily unavailable.
  - **Round robin**: rotate across selected models; unavailable/cooling models are skipped.
- Temporary failures such as 429, 502, 503, 504, connection errors and timeouts should move to the next candidate.
- Authentication/permission failures such as 401/403 should mark that candidate unhealthy/configuration-error instead of repeatedly retrying it.
- Do not retry indefinitely. At most try each eligible candidate once per filtering task.
- Track lightweight health state such as last success/error, cooldown-until, recent 429 count and latency without creating excessive telemetry.
- Free/flash-model congestion is expected runtime behavior, not a failure of Scrapling or the main chat pipeline.

### SCRAPLING-FILTER-03 Capability floor
- Pre-filter candidates need reliable text instruction following and structured/chunk-ID output; vision, tool use and reasoning are not required.
- Prefer >=32K context; >=64K is more comfortable for large cleaned pages.
- Strong 7B/8B instruct-class models are a minimum practical tier; ~14B or modern Flash/Mini-class models are preferred when free/cheap.
- Reasoning should remain off/low for this role.

### SCRAPLING-VPS-01 Current deployment checkpoint
- New RackNerd worker: Debian 13, ~2.4 GiB RAM, ~29 GiB root disk, existing ~1.3 GiB swap partition; swappiness adjusted toward 20.
- Scrapling 0.5.2 and Patchright/browser dependencies were installed successfully.
- The attempted tmux finish step did not create a session because the mobile paste concatenated commands; current observed state is **no tmux session**.
- Scrapling MCP systemd service / HTTPS Caddy endpoint / final bearer-token handoff have **not yet been verified as created and active**.
- Resume from service + HTTPS setup; do not reinstall the already-completed Python/browser stack unless a reproduced error requires it.
