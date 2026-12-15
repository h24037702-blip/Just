# Veyr Plugin Executor

This service is the narrow VPS2 execution boundary for Agent Plugin Host script hooks.

It deliberately does **not** accept arbitrary shell commands from the browser, model, plugin manifest, or Edge Function. Install requests contain a package SHA-256 and a bounded hook index. Invoke requests can select only a hook ID already stored in that index. The executor chooses the interpreter from the script file extension.

## Runtime contract

- `GET /health`: local health check.
- `POST /v1/install`: authenticated, downloads a short-lived private Storage URL, verifies SHA-256, safely extracts ZIP entries, rejects symlinks/path traversal, and writes the hook allowlist.
- `POST /v1/invoke`: authenticated, re-verifies the allowlisted script SHA-256 and executes one allowlisted `.js/.mjs/.py/.sh` hook with JSON on stdin.
- invocation IDs are cached in memory to make immediate retries idempotent.
- hook execution is serialized (concurrency 1).
- stdout is capped at 256 KiB and hook timeouts are capped at 15 seconds.

## Deploy on VPS2

Preferred path from an updated Veyr checkout:

```sh
sudo bash scripts/veyr-plugin-executor-bootstrap.sh
```

The bootstrap is idempotent. It creates the dedicated service user/directories, generates or reuses the executor token, installs and starts systemd, checks loopback health, detects the existing Caddy HTTPS site, mounts the executor under `/plugin-executor/`, validates/reloads Caddy, and writes the resulting URL/token to the root-only `/root/VEYR-PLUGIN-EXECUTOR-STATUS.txt`.

If the VPS already has `SUPABASE_PROJECT_REF`, `SUPABASE_ACCESS_TOKEN`, and the Supabase CLI, the same bootstrap also syncs `VEYR_PLUGIN_EXECUTOR_URL` and `VEYR_PLUGIN_EXECUTOR_TOKEN` into Edge secrets. Otherwise the status file contains the exact two values for the existing remote-release environment.

Manual equivalent, kept for recovery/debugging:

Create a dedicated account and directories:

```sh
sudo useradd --system --home /var/lib/veyr-plugin-state --shell /usr/sbin/nologin veyr-plugin
sudo install -d -o root -g root -m 755 /opt/veyr-plugin-executor
sudo install -d -o veyr-plugin -g veyr-plugin -m 700 /opt/veyr/plugins /var/lib/veyr-plugin-state
sudo install -d -o root -g root -m 700 /etc/veyr
```

Copy `server.mjs` to `/opt/veyr-plugin-executor/server.mjs`, copy the systemd unit to `/etc/systemd/system/veyr-plugin-executor.service`, and create `/etc/veyr/plugin-executor.env` from the example with a long random token.

The service binds to `127.0.0.1`. Put the existing VPS reverse proxy in front of it over HTTPS and keep the Bearer token requirement. `Caddyfile.example` shows the narrow localhost proxy shape. In Supabase Edge secrets set:

- `VEYR_PLUGIN_EXECUTOR_URL=https://<existing-vps-domain>/<private-executor-prefix>`
- `VEYR_PLUGIN_EXECUTOR_TOKEN=<same token>`

Do not expose the executor token to the browser.

## Script I/O

A hook receives one JSON object on stdin:

```json
{
  "hook_event_name": "PreModelRequest",
  "invocation_id": "...",
  "plugin_id": "...",
  "package_hash": "...",
  "payload": {}
}
```

A script may return JSON on stdout. The runtime currently understands these bounded fields:

```json
{
  "system_message": "optional",
  "developer_message": "optional",
  "assistant_prefill": "optional",
  "replace_latest_user": "optional",
  "replace_assistant_content": "optional",
  "replace_tool_arguments": {"optional": "object"},
  "tool_result_append": "optional",
  "block": false,
  "block_reason": "optional"
}
```

Other output is preserved as `text` but is not treated as a privileged runtime instruction.
