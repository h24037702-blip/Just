# Veyr Library R2 bridge

Private object bridge for the Veyr document Library. Supabase Storage remains the fallback, so the Library keeps working when the R2 bridge is absent or has not completed deployment.

## Security model

- Browser clients never receive R2 credentials.
- Supabase Edge Functions call this Worker using `VEYR_LIBRARY_BRIDGE_SECRET`.
- Every call also carries the authenticated Veyr user id in `x-veyr-owner`.
- Object keys are forced under `<user-id>/...`.
- R2 remains private. No public bucket URL is required.
- The bridge secret stays in deployment secrets and is never committed to source.

## Deployment

`.github/workflows/deploy-library-worker.yml` remains manually runnable and also runs when the isolated R2 bridge workflow, Worker, or smoke test changes.

The workflow is fail-closed:

1. verify Cloudflare credentials, the dedicated bridge secret, and the existing Veyr Supabase deployment token;
2. create `veyr-library` if needed, then require `r2 bucket info` to succeed;
3. deploy the Worker with the private `LIBRARY` binding and bridge secret;
4. run a temporary-object smoke test covering PUT / HEAD / GET / LIST / DELETE;
5. only after the smoke test succeeds, write `VEYR_LIBRARY_R2_URL` and `VEYR_LIBRARY_R2_SECRET` into Supabase Edge Function secrets.

If a required secret or Cloudflare R2 permission is missing, the workflow stops before Supabase is switched to R2. Existing Supabase Storage uploads therefore remain the active path.

## Recent tool history (separate private SQLite store)

The existing machine-authenticated bridge also exposes /v1/tool-history. The new
ToolHistoryLedger Durable Object uses one object per owner; individual threads
retain six completed tool turns, at most 2 KiB each, with 90-day idle expiration
and a 1024-thread LRU cap. This endpoint does not read/write Library objects.
The Supabase Edge proxy verifies the canonical completed reply and owner; no new
Supabase tables, R2 files, alarm, polling loop, or model request are used.
The foreground, detached worker and API chat paths share the same contract.
The existing detached VPS worker must be updated to the new worker.py for
detached history writes/older reads; the foreground path degrades gracefully.
