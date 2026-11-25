# Veyr release hardening · 2026-11-26

This file records the release gate for the V7.8-derived Veyr build. It is a deployment checklist, not a feature roadmap.

## What is hardened in this candidate

- Normal Chat resolves its active versioned prompt from `conversation_profiles → generation_ports → prompt_templates` while retaining the existing attachment, Voss Advice, image-generation and tool loop.
- Runtime Provider/model selection uses canonical `llm_providers + enabled_models`; stale `user_settings.default_model` cannot silently override a canonical Provider.
- Provider activation/default changes are atomic database RPCs with unique active/default constraints.
- Built-in API secrets are bound to their official provider hosts; custom gateways require a `VEYR_PROVIDER_*_API_KEY` secret (or explicit operator allowlist). Credential-bearing requests do not follow redirects.
- Long-thread requests reconstruct the selected branch even when summarisation is disabled; `enabled_models.context_length` participates in budgeting.
- RP/council/outbound and legacy fixed-owner RLS paths are owner scoped. Wallet RPCs no longer accept anonymous/PUBLIC execution or a foreign browser `user_id`.
- Owner-only Edge functions and all shared MCP endpoints accept the configured owner JWT (or their explicit machine credential), rather than any authenticated account.
- Library TXT/Markdown parsing uses byte-range resumable reads with a claim/CAS cursor so duplicate workers cannot regress progress.
- R2 bridge, mail bridge, third-party MCP and TTS credential paths reject unsafe redirects; operator URLs require HTTPS.
- Cloudflare Static Assets base path, service-worker navigation, Supabase project ref usage, cron callbacks and database callback URLs are deployment-owned rather than bound to the original repository/project.
- `supabase/schema.sql` includes the Veyr release tail, including Library/assets/image/Provider/branch structures and both final hardening migrations.
- GitHub validation runs `npm run check`, `npm test`, and `npm run build -- --base=/`; Cloudflare Git integration owns frontend deployment. Edge validation always runs, while Edge deployment is skipped cleanly until its Supabase deployment secrets are configured.

## Fresh Supabase deployment

1. Create the owner account first and obtain its auth UUID.
2. Run the current `supabase/schema.sql`. The legacy placeholder UUID in table defaults is still documented at the top of that file and should be replaced with the owner UUID before running the schema. Final RLS does not rely on that placeholder for authorization.
3. Set Edge secrets. Minimum practical set:
   - `SUPABASE_SECRET_KEYS`
   - `VEYR_OWNER_USER_ID` (preferred; `HAMSTER_OWNER_USER_ID` remains a compatibility alias)
   - `HAMSTER_MCP_KEY` if MCP is used
   - the Provider secret named by `llm_providers.secret_name`
   - `VEYR_ALLOWED_ORIGINS` when the deployed browser origin differs from the deployed Veyr Cloudflare origin
4. In Supabase Vault set `veyr_functions_base_url` to `https://<project-ref>.supabase.co`. Set `push_dispatch_secret` if push dispatch is used.
5. Deploy Edge Functions, then run the manual `Database Types Check` workflow against this project. Do not point type generation at another project.

## Existing database upgrade

Apply unapplied migrations in timestamp order, including:

- `20261125107900_veyr_release_hardening.sql`
- `20261125108000_veyr_owner_policy_hardening.sql`

Do not reset the database. After migrations are applied, regenerate `src/supabase/database.types.ts` from the real deployed project and run the manual database-types check.

## Release verification performed in the build workspace

- Dependency-independent tests: **311 / 311 passed**.
- Veyr release-hardening tests: **17 / 17 passed**.
- TypeScript/TSX parser scan: **190 files, 0 syntax errors**.
- Full `npm test`: the same 311 tests pass; 15 test files cannot start in the current build workspace because the interrupted dependency install left `@electric-sql/pglite`, local `typescript`, and `@supabase/supabase-js` unavailable.
- `npm run check` is likewise blocked here by missing local `vite/client` and `node` type packages. `npm ci --offline` confirms the cache is incomplete. This is an environment limitation, so GitHub CI is the authoritative online install/build gate for the final upload.

## Intentionally unfinished roadmap items

The following are still planned features, not silently claimed as completed by this hardening pass: EPUB/DOCX/PDF parsers, embedding worker/index-management UI, hybrid vector+FTS RAG/neighbour expansion, Library MCP, full Vision runtime, multi-provider image adapter, separate Regenerate, Context Inspector/manual exclusion, Skill Library, Web Search, final homepage rearrangement and full visual/de-author rebrand.
