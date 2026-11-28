#!/usr/bin/env bash
set -euo pipefail

mapfile -d '' edge_entries < <(
  find supabase/functions -mindepth 2 -maxdepth 2 -type f -name index.ts \
    ! -path 'supabase/functions/_*/*' -print0 | sort -z
)

if [[ "${#edge_entries[@]}" -eq 0 ]]; then
  echo "No Edge Function entrypoints found." >&2
  exit 1
fi

printf 'Checking %s Edge Function entrypoints with Deno...\n' "${#edge_entries[@]}"
npx --yes deno@2.5.6 check --no-lock --node-modules-dir=none \
  --config supabase/functions/conversation-dispatch/deno.json \
  "${edge_entries[@]}"
