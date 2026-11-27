#!/usr/bin/env bash
set -euo pipefail

: "${SUPABASE_PROJECT_REF:?SUPABASE_PROJECT_REF is required}"
: "${SUPABASE_ACCESS_TOKEN:?SUPABASE_ACCESS_TOKEN is required}"

mode="${1:-preflight}"
if [[ "$mode" != "preflight" && "$mode" != "apply" ]]; then
  echo "Usage: $0 [preflight|apply]" >&2
  exit 2
fi

# Exact allowlist for the complete Veyr schema delta that was added on top of
# the original Just repository. Anything else in the remote dry-run fails closed.
approved_migrations=(
  20261125100000_veyr_retrieval_foundation.sql
  20261125100500_veyr_library_storage.sql
  20261125101000_veyr_model_capabilities.sql
  20261125101500_veyr_text_retrieval.sql
  20261125102000_veyr_embedding_status.sql
  20261125102500_veyr_parse_jobs.sql
  20261125103000_veyr_library_external_storage.sql
  20261125103500_veyr_library_provider_uniqueness.sql
  20261125104000_veyr_library_register.sql
  20261125104500_veyr_chat_continuity.sql
  20261125105000_veyr_chat_branch_append.sql
  20261125105500_veyr_chat_branch_switch.sql
  20261125106000_veyr_chat_safe_delete.sql
  20261125106500_veyr_chat_search_cjk.sql
  20261125107000_veyr_chat_archive_service_context.sql
  20261125107500_veyr_voss_advice.sql
  20261125107600_veyr_chat_assets.sql
  20261125107700_veyr_image_settings.sql
  20261125107800_veyr_provider_canonicalization.sql
  20261125107900_veyr_release_hardening.sql
  20261125108000_veyr_owner_policy_hardening.sql
  20261126073000_veyr_embedding_worker_control.sql
  20261126080000_veyr_hybrid_retrieval.sql
  20261126090000_veyr_context_exclusion.sql
  20261126091000_veyr_skill_library.sql
  20261126092000_veyr_web_search.sql
  20261126103000_veyr_parser_upgrade_reset.sql
  20261126110000_veyr_library_lifecycle.sql
  20261126123000_veyr_voss_advice_hardening.sql
  20261126130000_veyr_people_wiki_visual_profiles.sql
  20261127070000_veyr_visible_provider_keys_and_model_roles.sql
  20261127071000_veyr_model_roles_expand.sql
  20261127083500_veyr_model_catalog_error_transparency.sql
  20261127095500_veyr_chat_append_rpc_restore.sql
  20261127102500_veyr_chat_schema_bridge.sql
  20261127103500_veyr_chat_branch_rpc_bridge.sql
  20261127070000_veyr_visible_provider_keys_and_model_roles.sql
)

migration_list_log="veyr-remote-migration-list.txt"
dry_run_log="veyr-remote-db-dry-run.txt"
functions_log="veyr-remote-functions-list.txt"

printf 'Veyr remote release %s for project %s\n' "$mode" "$SUPABASE_PROJECT_REF"

# Verify every approved migration is actually present locally before touching remote state.
for migration in "${approved_migrations[@]}"; do
  if [[ ! -f "supabase/migrations/$migration" ]]; then
    echo "❌ Approved Veyr migration is missing locally: $migration" >&2
    exit 3
  fi
done

supabase link --project-ref "$SUPABASE_PROJECT_REF"
supabase migration list --linked | tee "$migration_list_log"
supabase db push --linked --dry-run | tee "$dry_run_log"

python - "$dry_run_log" "${approved_migrations[@]}" <<'PY'
from pathlib import Path
import re
import sys

log_path = Path(sys.argv[1])
approved = set(sys.argv[2:])
text = log_path.read_text(errors='replace')

# Supabase CLI dry-run lists pending migrations by filename. Parsing filenames
# avoids confusing already-applied remote history timestamps with pending work.
mentioned = set(re.findall(r'(?<![A-Za-z0-9_])(20\d{12}_[A-Za-z0-9_.-]+\.sql)(?![A-Za-z0-9_])', text))
unknown = mentioned - approved
if unknown:
    print('❌ Dry run contains migration files outside the approved Veyr release set:')
    for item in sorted(unknown):
        print('  ', item)
    raise SystemExit(4)

# If the CLI explicitly says there are migrations to push but its output format
# changed enough that no filename could be parsed, fail closed instead of guessing.
needs_push = bool(re.search(r'Would push|migrations? to push|pending migrations?', text, re.I))
up_to_date = bool(re.search(r'up to date|No migrations to push', text, re.I))
if needs_push and not mentioned and not up_to_date:
    print('❌ Supabase dry-run reports pending migrations but filenames could not be parsed.')
    print('Review the dry-run log before applying anything.')
    raise SystemExit(5)

print(f'✅ Remote dry-run is inside the approved Veyr migration set ({len(mentioned)} pending file(s)).')
if mentioned:
    for item in sorted(mentioned):
        print('  ', item)
PY

if [[ "$mode" == "preflight" ]]; then
  cat <<TXT

✅ Preflight finished. Remote database was not modified.
Logs kept locally:
  - $migration_list_log
  - $dry_run_log

Run this same script with "apply" only after this preflight is clean.
TXT
  exit 0
fi

# Hosted mutation is intentionally explicit. All current Veyr migrations are
# applied in one database push so the user does not have to revisit Supabase in batches.
supabase db push --linked --yes

# Regenerate committed types from the real deployed schema in the same Supabase session.
npm run db:types:generate

# Shared auth/cors/owner/provider helpers changed during Veyr work and are imported
# across most functions, so deploy all local functions in one CLI operation rather
# than risking a stale bundle behind a seemingly unchanged function directory.
bash scripts/deploy-edge-functions.sh
supabase functions list --project-ref "$SUPABASE_PROJECT_REF" | tee "$functions_log"

# Re-read migration history after apply so the release leaves an auditable local log.
supabase migration list --linked | tee "$migration_list_log"

cat <<TXT

✅ VEYR_SUPABASE_REMOTE_RELEASE_COMPLETE
Database migrations, generated database types, and all local Edge Functions are now aligned.
Local audit logs:
  - $migration_list_log
  - $dry_run_log
  - $functions_log

src/supabase/database.types.ts may have changed and should be committed after the release.
TXT
