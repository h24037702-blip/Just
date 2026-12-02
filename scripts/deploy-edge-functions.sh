#!/usr/bin/env bash
set -euo pipefail
# Edge deploy trigger: migration gate is force-with-lease safe.

: "${SUPABASE_PROJECT_REF:?SUPABASE_PROJECT_REF is required}"

# VEYR_DEPLOY_FUNCTIONS may be a comma-separated allowlist for a staged release.
# Without an allowlist, use one Supabase CLI deployment for all local functions.
# This is both faster and avoids dozens of separate hosted deployment operations.
if [[ -z "${VEYR_DEPLOY_FUNCTIONS:-}" ]]; then
  for release_attempt in 1 2 3; do
    if release_output=$(supabase functions deploy --use-api --project-ref "$SUPABASE_PROJECT_REF" --yes 2>&1); then
      printf '%s\n' "$release_output"
      exit 0
    else
      release_status=$?
    fi
    printf '%s\n' "$release_output"
    if [[ "$release_attempt" -eq 3 ]] || [[ "$release_output" != *"Bundle generation timed out"* && "$release_output" != *"body timed out"* ]]; then
      exit "$release_status"
    fi
    printf 'Transient all-function bundling timeout; retry %s/3\n' "$((release_attempt + 1))"
    sleep 5
  done
fi

# Staged releases still retry the failed function only.
release_allowlist=",${VEYR_DEPLOY_FUNCTIONS:-},"
for release_directory in supabase/functions/*/; do
  [[ -f "${release_directory}index.ts" ]] || continue
  release_function=$(basename "$release_directory")
  [[ "$release_function" != _* ]] || continue
  if [[ -n "${VEYR_DEPLOY_FUNCTIONS:-}" && "$release_allowlist" != *",${release_function},"* ]]; then
    continue
  fi
  for release_attempt in 1 2 3; do
    if release_output=$(supabase functions deploy "$release_function" --use-api --project-ref "$SUPABASE_PROJECT_REF" --yes 2>&1); then
      printf '%s\n' "$release_output"
      break
    else
      release_status=$?
    fi
    printf '%s\n' "$release_output"
    if [[ "$release_attempt" -eq 3 ]] || [[ "$release_output" != *"Bundle generation timed out"* && "$release_output" != *"body timed out"* ]]; then
      exit "$release_status"
    fi
    printf 'Transient bundling timeout for %s; retry %s/3\n' "$release_function" "$((release_attempt + 1))"
    sleep 5
  done
done
