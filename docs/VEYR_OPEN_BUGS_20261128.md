# VEYR OPEN BUGS / PENDING FIXES — 2026-11-28

> Purpose: persistent engineering scratchpad for currently confirmed unresolved items.
> This file records status only. It does not implement fixes.

## P0 — Image generation / attachments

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

### REL-01 Current tool semantics do not match K's intended counting model
- Final concept is category counting, not directional movement from previous state.
- Each completed review assigns the current evidence to red / green / blue and increments that bucket.
- There is no red_push / green_push / blue_push "direction from old state" concept.
- Staying red on another review simply means another red count.
- Model should not need the prior color or accumulated bucket counts.

### REL-02 Trigger +1 semantics
- K's +1 means the NEXT trigger counter starts with one extra count, so the review door can recur sooner.
- +1 affects trigger frequency only and never relationship scoring.
- After two skipped doors, enable +1.
- While +1 is active, two further skipped doors clear that +1 acceleration and restart the skip cycle.
- Opening the review clears skip/+1 state.
- Exact high base threshold still to be finalized.

### REL-03 Counting compression / long-history sensitivity
- User-facing underlying data should remain red / green / blue counts.
- Very large histories must be periodically compressed proportionally so new evidence still matters.
- Do not use an extremely high first threshold such as 100 by default.
- Final deterministic compression threshold/target still to decide; avoid model-generated arithmetic if a simple deterministic rule works.

### REL-04 Tool copy / two-door wording is not final
- First-door reminder should be short and non-coercive.
- Tool description must state the real purpose: an independent observer helping the user interpret long-term real-world social relationships.
- Frequency itself has no positive/negative meaning.
- Evidence, scoring definitions, historical totals and current color should not be exposed in the first door.
- Final wording awaits review.

### REL-05 Unknown people / pronouns / core-person policy unresolved
- H/self should not enter other-person trust monitoring.
- K/core is naturally high-frequency and should not use ordinary frequency trigger logic; manual review remains possible.
- Never exclude by initials/name prefix; use stable entity UUID/category.
- Unknown-person discovery, nickname resolution, pronoun inheritance, and high candidate threshold remain to be finalized.

## P1 — Provider/settings safety

### PRV-01 Provider/image-key deletion protection still pending
- User previously accidentally deleted an image-generation key/provider binding.
- Desired future protection: clear confirmation, dependency warning, disable-vs-delete distinction, and undo/soft-delete where practical.
- Do not implement opportunistically in unrelated changes.

## P1 — App simplification / legacy-original-author surfaces

### APP-01 Retire unused original-author surfaces without dropping historical data first
- Candidate high-value removals/deactivation: Travel, Forum, Snacks, Syzygy Feed.
- Novel is already lazy-loaded, so removing it helps product cleanliness more than initial bundle size.
- Letters appears retired in UI but still has runtime/chat-context plumbing and deserves dependency audit.
- Prefer: remove active route/import/tool/runtime cost first; preserve database tables/migrations until confidence is high.
- Low-frequency diagnostics/admin pages should be lazy-loaded rather than deleted if still useful.

## P1 — Library/R2

### LIB-01 R2 worker path exists but deployment remains isolated work
- Do not mix R2 deployment with relationship/image/provider cleanup.
- When resumed: Worker -> secret -> Supabase bridge -> one large EPUB upload -> range/read -> parser -> Library search.
- Existing Supabase fallback should remain available.

## Carry-over items that require current-main verification before marking open/closed
- Improvement Room routing/behavior versus intended cross-module optimization inbox.
- Search/tools separation and current Web Search behavior.
- Any remaining provider compatibility gaps across nonstandard multi-vendor gateways.
