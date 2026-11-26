# Veyr V6 - model catalog transparency and runtime repair

- Decouple live `/models` catalog from `enabled_models` state loading. A stale DB row/schema can no longer erase an otherwise successful live model list.
- Show full error detail from Supabase Edge Functions / PostgREST: stage, HTTP status, body, code, details and hint; API keys are redacted.
- Preserve upstream model-catalog network errors instead of replacing them with generic `请求失败`.
- Preserve outer chat runtime error details instead of replacing them with generic `请求失败`.
- Add idempotent `enabled_models` hardening migration and owner-checked `veyr_enable_model_v2` RPC for reliable manual enablement.
- High-contrast dark Veyr styling for Settings/API surfaces; remove legacy pale-pink panel rules and fix provider-card wrapping on mobile.
- Bump PWA cache namespace to V6 so the new Settings UI actually replaces stale cached shells.
