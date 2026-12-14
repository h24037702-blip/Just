# Veyr Memory runtime audit — 2026-12-14

This file records the pre-change memory call sites so Chat-specific retrieval work does not silently alter other surfaces.

## Current readers

| Surface | Read path | Current behaviour | Change in this branch |
| --- | --- | --- | --- |
| Chat / chitchat | `openrouter-chat -> maybeInjectMemory` | hybrid confirmed + text pending; default 10/4, recent fallback 4/2 | **Yes**: Chat-only policy becomes contextual, group-aware and bounded |
| Snack Feed | `openrouter-chat -> maybeInjectMemory` | shares default 10/4 policy | **No behavioural change** |
| Syzygy Feed | `openrouter-chat -> maybeInjectMemory` | shares default 10/4 policy | **No behavioural change** |
| Bubble Chat | `openrouter-chat -> maybeInjectMemory` | shares default 10/4 policy | **No behavioural change** |
| Language Practice | `openrouter-chat -> maybeInjectMemory` | hybrid/text with smaller 4/2 policy | **No behavioural change** |
| RP Room | independent RP continuity | not in Memory auto-injection list | **No change** |
| WeChat reply | resident/recent group context | pinned confirmed groups first; remaining groups by latest member activity, bounded | **Changed** |
| Auto letter | resident/recent group context | pinned confirmed groups first; remaining groups by latest member activity, bounded | **Changed** |
| Forum AI | semantic Memory search + group doorplates | current thread/reply query; AI new-thread without direction gets a small recent-group backdrop | **Changed** |
| Memory Vault | CRUD/import/extraction | management surface | **Yes**: exposes group correction controls |
| Embedding worker | confirmed sidecar embeddings | background indexing | **No change** |

## Public invariants for this change

1. `memory_entries` remains canonical. Grouping is additive sidecar data.
2. Existing memories without provenance or a group remain valid and searchable.
3. A session is source provenance, not a semantic group. One session may contain many groups; a group may span sessions.
4. Automatic grouping is conservative. Ambiguous memories stay ungrouped.
5. Manual membership/title changes win over later automatic grouping.
6. Chat keeps at least one best-effort memory when the memory library is non-empty.
7. Chat short/deictic prompts may use previous user text for retrieval; self-contained prompts search independently.
8. Group hits inject a short doorplate plus a small number of members, under the existing memory token budget.
9. Active Chat group search is unseen-first within the current tool context, never unseen-only.
10. No persistent “model has read this memory” ledger is created.
11. Cross-window semantic duplicate suppression is intentionally out of scope. The user may delete duplicate pending rows manually.
12. Embedding failure falls back to text retrieval; group/provenance failure falls back to ordinary memory retrieval.
13. Feed and RP are not silently migrated to Chat policy. Forum gets its own relevance policy; WeChat/letters get pinned-plus-recent group context.
