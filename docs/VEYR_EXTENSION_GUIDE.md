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

## Pinned real-plugin acceptance

CI now exercises the importer against two public plugin archives pinned to immutable commit SHAs. This is intentionally separate from the synthetic parser fixtures:

- `severity1/claude-code-prompt-improver@50aae187bb4f08b852f318234b654df3332726a4` (MIT): verifies a real GitHub archive root prefix, one lazy Skill, real `UserPromptSubmit` / `PreToolUse` commands pointing at `scripts/engine.py`, and explicit rejection of the unsupported `SubagentStart` event.
- `wakatime/claude-code-wakatime@95eba979962ee195aef71eaffed3be812fb8c5f3` (BSD-3-Clause): verifies that the real extensionless `scripts/run` wrapper is preserved but not silently promoted into the executor allowlist, while unsupported `SubagentStop` remains visible in the compatibility report.

The acceptance command is `npm run plugin:acceptance:real`. It downloads only those two pinned archives during CI, enforces a 12 MiB per-archive cap and a bounded fetch timeout, then parses the original ZIP bytes with the same browser importer code. It does not call a model, install the external plugins into the user's account, execute their scripts, or contact their runtime services.

This test also protects GitHub/codeload ZIPs that contain a repository-root directory. Hook paths declared as `${CLAUDE_PLUGIN_ROOT}/scripts/...` are resolved relative to the plugin's own `hooks/hooks.json` root, so a real archive does not lose executable hook scripts merely because its entries are prefixed by `repo-commit/`.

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


## Plugin security guard

Plugin security is component-scoped. A package is not disabled merely because one file is suspicious.

- Import/update runs a deterministic local scan. It does not call a model and does not add per-chat token cost.
- Explicit remote-download-and-execute, sensitive host secret/path access, destructive host commands, and private/metadata network targets quarantine the affected script hook or MCP component.
- `eval`, `new Function`, process spawning, unknown public domains, and encoded-content-plus-execution patterns are recorded as warnings unless they combine into a high-risk execution path.
- Ordinary Base64 encode/decode is not a security finding.
- Known model API hosts remain usable. Other literal public outbound domains are surfaced in the security log instead of silently disappearing.
- Script hooks execute through the dedicated VPS executor only when its `/health` endpoint reports `sandbox: "bubblewrap"`.
- Bubblewrap exposes the canonical package read-only at `/plugin`, a plugin-specific writable state directory at `/state`, a fresh `/tmp`, and the minimum interpreter/TLS/DNS runtime files. Other plugin directories, Veyr configuration, host home directories and host secrets are absent from the sandbox.
- The executor still runs under the existing hardened systemd service. Bubblewrap adds a per-hook filesystem/process namespace rather than replacing the outer service boundary.
- Canonical plugin package files are immutable during execution. A third-party script cannot silently overwrite its installed package; a new package version must enter through Plugin Host and be scanned again.
- Settings → Agent Plugin Host → 插件安全模式 temporarily skips all third-party middleware, Skills, Hooks and plugin-linked MCPs without modifying package enabled state or chat history.
- The same panel exposes the most recent plugin security events, including import findings, outbound-domain observations, safe-mode changes and runtime sandbox blocks.

The deliberate compatibility tradeoff is network scope: the low-overhead default does not put every hook behind a heavyweight per-request network namespace/proxy. Private/local/metadata targets and explicit exfiltration/execution patterns are blocked; literal public targets are logged, and filesystem/secret isolation means plugins cannot read Veyr host secrets to send them elsewhere. A future opt-in brokered-network mode can be added for plugins that need a strict public-domain allowlist.
