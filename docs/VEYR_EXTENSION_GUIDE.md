# Veyr Agent Plugin Host Extension Guide

This guide describes the first P0 plugin-host contract introduced on 2026-12-15. The host is intentionally an adapter layer over Veyr's existing chat, Skill, MCP, Storage, durable-generation and provider runtime. Extensions must reuse those systems instead of creating parallel memory, retrieval, streaming or tool infrastructures.

## Package model

Veyr accepts a ZIP package and preserves the exact original bytes in the private `veyr-plugin-packages` Storage bucket. The package SHA-256 is the canonical installation identity. Metadata and the deterministic runtime representation live in `veyr_plugin_packages` and `veyr_plugin_runtime_configs`.

Recognized package material currently includes:

- `.codex-plugin/plugin.json`
- `.claude-plugin/plugin.json`
- `agents/openai.yaml` plus its referenced instruction file
- `skills/<name>/SKILL.md` and a root `SKILL.md`
- `hooks/hooks.json` or a root `hooks.json`
- `.mcp.json`
- package-local `.js`, `.mjs`, `.py` and `.sh` hook scripts
- `commands/`, `references/` and `assets/`, which are identified and preserved without becoming permanent prompt material
- standalone legacy Markdown/text input, which remains preserved even when it has no executable component

Import is deterministic and reports approximate package-text, always-on middleware and lazy-Skill token budgets before any model call.

The importer rejects encrypted ZIPs, absolute or parent-traversal paths, oversized entries and packages that exceed the bounded inflated-size/file-count limits.

## Compatibility report

Every recognized component is classified independently:

- **supported**: Veyr has a directly wired equivalent.
- **adapted**: Veyr uses a documented semantic approximation.
- **executor-required**: the component needs the VPS2 executor and is skipped when that service is unavailable.
- **unsupported**: the original configuration is retained, but Veyr does not execute it.

A package may therefore be partly useful even when one component is unsupported. A failing extension must not take down ordinary chat.

## Request middleware

Enabled packages are evaluated inside the existing `openrouter-chat` generation path. Activation can be always-on or keyword-gated. Matching packages can contribute model/provider binding, system/developer/profile instructions, assistant prefill, response-extractor hints, provider extra-body fields, safe custom headers and a tool allowlist. Provider/model/profile inputs participate in the existing runtime fingerprint.

Middleware runs in the current generation. It does not create a second model call. Protected request fields such as messages, tools, model, system and stream cannot be replaced through arbitrary extra-body data. Credential-bearing headers such as Authorization, API keys and cookies are blocked from plugin header injection.

## Hooks

The P0 runtime directly wires all eight lifecycle events:

- `SessionStart`
- `UserPromptSubmit`
- `PreModelRequest`
- `PostModelRequest`
- `PreToolUse`
- `PostToolUse`
- `Stop`
- `SessionEnd`

`PostToolUseFailure` adapts to `PostToolUse`; the payload retains the tool result state. `PreCompact` adapts to `PreModelRequest` without creating an extra summarization model call.

Browser-side hooks call `veyr-plugin-hook` only when the triggered package metadata declares that event. `PreToolUse` can return bounded `replace_tool_arguments`, `block` and `block_reason` fields. `PostToolUse` can return bounded `tool_result_append`. `PostModelRequest` can return bounded `replace_assistant_content` for deterministic response transformation. Hook failures are fail-open for ordinary chat and tools.

## Skills

Plugin Skills use stable runtime names beginning with `skill_plugin_`. Only the Skill name, description and version enter the ordinary optional Skill catalog. The body remains in the original private package. When the model selects `read_skill`, Veyr downloads the package, verifies/reparses it, and returns that single Skill body.

This keeps ordinary turns cheap and prevents all installed extension documentation from becoming permanent prompt ballast.

## MCP

HTTPS Streamable HTTP MCP definitions are linked into the existing External MCP Registry and remain disabled until the containing plugin is enabled. They do not create a second MCP registry.

Stdio MCP definitions are recognized as `executor-required`. The current P0 compatibility report preserves their command, args metadata and environment-variable names without executing them in the browser. A future executor bridge may expose a stdio server only through a bounded authenticated Veyr adapter; raw shell command execution is not a compatibility mechanism.

## VPS2 script executor

`services/veyr-plugin-executor/server.mjs` is the narrow execution boundary for package-local hook scripts. It:

- binds to localhost by default;
- requires a long Bearer token;
- downloads only a short-lived signed private package URL;
- verifies the package SHA-256 before installation;
- rejects ZIP path traversal and symlink entries;
- stores an explicit allowlist of hook IDs, script paths and per-script SHA-256 values;
- re-checks the script SHA-256 immediately before every invocation;
- chooses the interpreter from the allowlisted script extension;
- uses `spawn(..., { shell: false })`;
- serializes hook execution to concurrency 1;
- enforces time and output caps;
- keeps mutable plugin state outside the immutable package directory.

The systemd unit adds a 256 MB memory cap, 60% CPU quota, task cap, strict filesystem protection and no ambient capabilities. `Caddyfile.example` keeps the service on localhost behind the existing HTTPS reverse-proxy boundary.

## Degradation contract

If the package database cannot be read, plugin runtime degrades to ordinary Veyr chat. If the executor is absent, script hooks are skipped while non-script components continue. If an External MCP registration fails, the package still installs. If a hook fails, ordinary tools continue unless a successfully executed `PreToolUse` hook explicitly returned `block: true`.

The host must never restore full pre-compaction history, bypass durable-generation idempotency, write secrets into public package metadata, or require a second Memory/Library/MCP/streaming subsystem.

## Extension acceptance checklist

Before an extension is considered compatible:

1. Import the original ZIP and inspect the per-component compatibility report.
2. Confirm the original package remains downloadable and its SHA-256 is stable.
3. Enable the package and verify unmatched keyword activation produces no executor request.
4. Verify optional Skill bodies appear only after `read_skill`.
5. Verify remote MCP entries reuse External MCP Registry.
6. Exercise one middleware modification and one supported hook.
7. Disable the executor and confirm ordinary chat/tools still work.
8. Run `npm run check`, `npm test`, Edge import checks and the production build.
9. Re-test durable generation resume and first-provider-round compaction after any host change.
