# Veyr Batch 02 — Library / RAG / Vision / Skills / Web

This checkpoint is cumulative on top of the already-released Stash → Library Batch 01.
It records what is actually implemented so later work does not confuse schema, UI, runtime wiring, or planned work.

## Implemented in this batch

### Library ingestion
- PDF, DOCX, and EPUB parser adapters integrated into the recoverable Library parse pipeline.
- Binary documents are normalized into a private prepared-chunk sidecar before batched chunk insertion.
- TXT/Markdown retain range-based resumable parsing.
- Parser jobs remain restartable and ownership-scoped.
- PDF parsing has page/image limits and CJK CMap support; scanned/image-only pages are handled by resumable vision OCR using the active Provider capability catalog.

### Embeddings and index management
- Real embedding worker using the canonical LLM Provider credential/runtime model.
- Missing/rebuild modes, pause/resume/retry, persisted progress, content-hash idempotence.
- File-level vector status and rebuild controls.
- Active embedding profile cannot switch while the target profile still has missing/stale index work.

### Retrieval
- Hybrid Library retrieval with FTS, substring/trigram, and vector candidates fused with RRF.
- Text-only fallback remains available when embeddings are unavailable.
- Neighbor expansion is a first-class RPC so isolated chunks are not the only context returned.
- Library MCP exposes list/search/read/neighbors and is actually wired into ordinary Chat MCP aggregation.
- Reader-visible progress now provides a client-side spoiler boundary for Library search/read/neighbors/exact-find before正文 reaches model context. The ceiling is the furthest chunk actually displayed in Reader; old cursor-only installs receive a one-page compatibility approximation until Reader is opened again.
- Ordinary Chat only lifts that boundary when the user's current text explicitly asks for later/full-book material or permits spoilers. The model cannot self-authorize the override. Direct Reader navigation is trusted because opening the next page is itself the user's reading action.
- If Reader progress is unavailable, retrieval keeps the previous unrestricted behavior so Library remains fail-soft. No model call, database table, cron, or extra retrieval service is added for the boundary.

### Vision and image providers
- Chat sends opaque image asset IDs; signed URLs are created only at request time on the server.
- Vision is gated by canonical enabled-model capabilities.
- OpenAI-compatible, Responses, and Anthropic message shapes are adapted at the protocol boundary.
- Image generation keeps the existing asset/reference lifecycle while moving upstream calls behind a provider adapter.

### Chat controls
- Independent Regenerate creates an assistant sibling under the original user message.
- Context Inspector is read-only and does not spend a chat request or force a summary refresh.
- Per-message context exclusion preserves message/history/branch evidence while excluding the selected message from model context reconstruction.

### Skills
- Session Skills reuse versioned `prompt_templates` (`skill_*`) instead of introducing another prompt-content database.
- Prompt order is identity → style → rules → session skills.
- Skills can be published/versioned and toggled per conversation.
- Custom GPT / other agent configurations can be imported locally from JSON/TXT/Markdown into the Skill editor; imported instructions are treated as data and remain editable before publishing.

### Web Search
- Thin settings layer with Brave and Tavily adapters.
- Search keys remain server-side; arbitrary URLs / arbitrary environment-variable names are not user-configurable.
- Web Search is exposed as an MCP tool and degrades independently from normal chat.

### Home and product identity
- Real Image Library and Search pages added before putting those entries on the home screen.
- New default high-frequency Page 1/Page 2 layout; existing customized layouts are preserved unless they still match a known old default order.
- Retired Forum/Letters/Lounge/Wallet/Feed/Snacks/old Knowledge routes/data remain available but are removed from the new default home layout.
- User-visible product identity is Veyr. Legacy database/storage/protocol identifiers remain only where renaming would risk existing data compatibility.

## New migrations in Batch 02

Apply/reconcile these in order before deploying Edge code that depends on them:

1. `20261126073000_veyr_embedding_worker_control.sql`
2. `20261126080000_veyr_hybrid_retrieval.sql`
3. `20261126090000_veyr_context_exclusion.sql`
4. `20261126091000_veyr_skill_library.sql`
5. `20261126092000_veyr_web_search.sql`
6. `20261126103000_veyr_parser_upgrade_reset.sql` — OCR parser upgrade reset, atomically clears old-version chunks/cursors before resumable PDF OCR.

Do not blindly run the full historical migration directory against an existing manually-maintained Supabase project. Check migration history first and reconcile only the Batch 02 delta.

## New / materially changed Edge runtime pieces

- `veyr-embedding-worker`
- `veyr-library-mcp`
- `veyr-web-search-mcp`
- `veyr-library-parse` binary parser path
- `openrouter-chat` vision / context-inspector / branch-tip behavior
- `conversation-dispatch` session-skill composition
- shared embedding, image-provider, web-search-provider, binary-parser helpers

## Release gate

In a dependency-complete Codespaces environment, run:

```sh
npm run check
npm test
npm run build -- --base=/
```

Only commit/push when all three pass. Then reconcile the approved Library/RAG/OCR migrations before or together with Edge deployment.

## Still later / not claimed by this checkpoint

- external MCP registry
- full cost accounting
- R2 production migration
- deleting legacy/retired source code and data models
