# Veyr runtime foundation — 2026-12-12

## Runtime architecture

- `veyr-context-runtime` owns authenticated, owner-scoped canonical Chat branch reconstruction. It stores bounded, revision-validated snapshots and advances an unchanged branch from its previous tip using `veyr_chat_branch_delta`; cache loss falls back to `veyr_chat_branch_path`.
- `_shared/veyr_context_runtime.ts` owns deterministic serialization, runtime fingerprints, content-hash token estimates, payload sizing and context-exclusion normalization. Prompt, Skill, tool, Memory/Handoff-bearing system layers, compression settings and model context settings participate in the configuration fingerprint.
- `openrouter-chat` retains provider transport, tool-loop protocol, streaming transformation, durable generation-round replay, compression persistence and final response handling. It consumes canonical history from the runtime and retains an owner-scoped RPC/service fallback.
- `conversation-dispatch` caches the byte-stable prompt prefix by profile and template/Skill versions. Per-turn layers follow the stable prefix.
- Raw history, current-thread Summary, previous-chat Handoff, long-term Memory and task Checkpoint remain separate stores and responsibilities.

## Recovery contract

The client journals `saving_user`, `user_saved`, `generating`, `interrupted`, `completed`, `failed` and `stopped` with the full send scene. A persisted `(generation_id, round_index)` is claimed before a provider request. A second request with the same identity receives either the completed durable response, `202 GENERATION_IN_PROGRESS`, or the stored terminal failure; it cannot start another provider request. Stream persistence consumes a tee independently of the browser connection. Reload and network recovery query this state and make zero model calls. Regenerate creates a new attempt identity.

## Cost and effective-runtime inspection

The existing Context Inspector now shows ordered prompt layers, source/name/version, approximate characters/tokens, required/optional Skills, selected tools and active Search/Library/Archive/Vision/Reasoning/Memory/Summary/Handoff/Affect/contract rails. Its Cost section reads `llm_usage_daily`; it does not call a model. Telemetry includes request/history/system/tool/retrieval bytes, tool rounds, duplicate tool/search prevention, provider/model/module/success, cached and cache-write tokens, context time, client-observed provider TTFT, stream duration and total latency.

## Calls that can cost money

- A user-initiated new Chat generation or explicit regenerate/continue.
- Provider tool-loop rounds within the adaptive budget.
- A Summary refresh; every third refresh may include Handoff in that same request.
- Memory Extract and only the complex-candidate model merge path.
- Vision when pixel inspection is required, embeddings for semantic retrieval, and paid external Search/tools when selected.

The following are zero-model operations: reload recovery/status lookup, generation replay, Handoff toggle/read, Context/Cost Inspector, runtime snapshot/delta preparation, token estimates, deterministic Memory representative merge, image digest reuse and duplicate read-tool reuse.

## Deployment order

1. Apply `20261212171000_veyr_prompt_slimming.sql` if it is not already present.
2. Apply `20261212200000_veyr_runtime_foundation.sql` through `scripts/veyr-remote-release.sh`; do not reset the database.
3. Regenerate/check `src/supabase/database.types.ts` against the linked project.
4. Deploy through the existing `deploy-edge-functions.yml` / `scripts/deploy-edge-functions.sh` path, including `veyr-context-runtime`, then deploy the web client.

## Optimization acceptance

Reproducible local synthetic workload: `node --experimental-strip-types scripts/veyr-runtime-benchmark.mjs`.

| Scenario | Before | After | Evidence |
|---|---:|---:|---|
| First request, 100-message synthetic branch | 69,644 bytes | 139 bytes | Canonical history is represented by session/tip plus current delta; 99.8% payload reduction in the fixture. Runtime prompt layers are measured separately in production telemetry. |
| Streaming, 100 deltas over 101 rows | 100 list sorts | 1 initial sort, 0 delta sorts | 100 direct current-row patches; 1.398 ms in this local run. |
| Streaming full Markdown parses | up to one per visible delta | 0 while pending, 1 at completion | Pending assistant uses the lightweight path; completed content enters memoized Markdown once. |
| Long branch token estimation | all historical messages | appended delta only on valid snapshot | Runtime telemetry exposes `tokenRecomputedMessages`; exact hit is 0. |
| Long branch database message reads | full branch | 0 on exact hit; delta count on append | Runtime telemetry exposes `dbReadMessages`; cache loss deliberately degrades to full canonical reconstruction. |
| Network/reload recovery | could lead to another paid attempt | 0 provider calls | Durable generation-round claim/replay and explicit user-only new attempts. |
| Handoff refresh | potential separate summarization | 0 extra calls | Cadence 1/2 Summary only, 3 Summary + Handoff in the same response, repeating at 6/9. |
| Identical read tool + arguments in one generation | repeated execution | one execution, cached result thereafter | Mutation/current-state tools remain uncached. |

The following need deployed project/provider data and are intentionally not fabricated in this local report: actual Supabase round-trip timings, production prompt/tool/retrieval byte distributions, provider cache-hit ratios, real TTFT, embedding-call savings, Summary payback, Memory overlap/yield, and external Search charges. The new Inspector fields are the measurement path for those values.

## Verification

- `npm run check`: passed with the repository's seven existing warnings and zero errors.
- `npm test`: passed.
- `npm run build -- --base=/`: passed; existing chunk-size warnings remain.
- targeted runtime/performance regressions: passed.
- `git diff --check` and release/deploy shell syntax: passed.
- Edge Deno check: not completed in this environment because `https://deno.land/std@0.208.0/http/server.ts` was connection-refused during dependency fetch.
- `npm run db:types:check`: not executed to completion because this environment does not provide the required owner project value `SUPABASE_PROJECT_REF`; the checked-in types were updated manually and must be verified by the database-sync workflow.

## Known limits

- Provider TTFT is client-observed time to the first response body bytes; provider-internal queueing phases remain opaque unless that provider exposes them.
- Runtime snapshots are capped at 512 KiB and eight entries per session. Oversized or missing snapshots fall back safely to canonical reconstruction.
- Durable provider replay is capped at 4 MiB. An oversized response is marked failed instead of being falsely replayable.
- A reusable visual digest requires a successful configured vision prepass; direct multimodal chat without that prepass cannot invent a durable caption.
