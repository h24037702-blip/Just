# Veyr Library R2 bridge

Optional private object bridge for the Veyr library. Veyr can run with Supabase Storage first; this Worker becomes active only after an R2 bucket is available.

## Security model

- Browser clients never receive R2 credentials.
- Supabase Edge Functions call this Worker using `VEYR_LIBRARY_BRIDGE_SECRET`.
- Every call also carries the authenticated Veyr user id in `x-veyr-owner`.
- Object keys are forced under `<user-id>/...`.
- R2 remains private. No public bucket URL is required.

## Later deployment steps

1. Create an R2 bucket named `veyr-library`.
2. Deploy this Worker with the `LIBRARY` R2 binding from `wrangler.jsonc`.
3. Set the Worker secret `VEYR_LIBRARY_BRIDGE_SECRET`.
4. Set the same secret plus the Worker URL in Supabase Edge Function secrets:
   - `VEYR_LIBRARY_R2_URL`
   - `VEYR_LIBRARY_R2_SECRET`

Until those values exist, Veyr keeps using the Supabase Storage fallback.
