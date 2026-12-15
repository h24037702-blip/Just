# Veyr Detached Chat Worker

A single lightweight VPS2 process for true detached Chat execution.

- No browser.
- No Docker.
- No local LLM.
- No provider API keys.
- Uses only Python standard library.
- Supabase remains the source of truth.
- Claims jobs with a lease and checkpoints after each tool round.
- Provider calls continue through `openrouter-chat`.
- Direct MCP tools reuse the exact route snapshot discovered by the app.
- `search_memory` calls the existing Memory Search Edge Function under the same generation claim.

The worker is intentionally fail-soft: the app only chooses detached mode while a fresh
`veyr_runtime_workers` heartbeat is visible. If this service is offline, Chat keeps the
existing foreground path.

Deployment is not automatic yet. Install files under `/opt/veyr/chat-worker`, put the
service-role key in `/etc/veyr/chat-worker.env` with mode 600, create the low-privilege
`veyr` service user, then enable the systemd unit.

Do not put end-provider API keys in this worker.
