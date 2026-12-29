#!/usr/bin/env bash
set -euo pipefail

mode="${1:-preflight}"
profile_path="${2:-${VEYR_RELEASE_PROFILE:-}}"

# Direct bash invocations do not automatically add npm's local bin directory to PATH.
# Prefer the repository-pinned Supabase CLI so Codespaces and local releases use the
# same CLI version as CI without requiring a global installation.
if [[ -d "$PWD/node_modules/.bin" ]]; then
  export PATH="$PWD/node_modules/.bin:$PATH"
fi

if ! command -v supabase >/dev/null 2>&1; then
  echo "❌ Supabase CLI is unavailable. Run npm install (or npm ci) in the repository first." >&2
  exit 2
fi

if [[ "$mode" != "preflight" && "$mode" != "apply" ]]; then
  echo "Usage: $0 [preflight|apply] [profile.local]" >&2
  exit 2
fi

load_profile_file() {
  local file="$1"
  if [[ ! -f "$file" ]]; then
    echo "❌ Release profile not found: $file" >&2
    exit 2
  fi

  while IFS='=' read -r raw_key raw_value || [[ -n "${raw_key:-}" ]]; do
    local key value
    key="$(printf '%s' "${raw_key:-}" | tr -d '[:space:]')"
    value="${raw_value:-}"
    value="${value%$'\r'}"
    [[ -z "$key" || "$key" == \#* ]] && continue

    case "$key" in
      SUPABASE_PROJECT_REF|SUPABASE_ACCESS_TOKEN)
        if [[ "$value" == \"*\" && "$value" == *\" ]]; then
          value="${value:1:${#value}-2}"
        elif [[ "$value" == \'*\' && "$value" == *\' ]]; then
          value="${value:1:${#value}-2}"
        fi
        export "$key=$value"
        ;;
    esac
  done < "$file"
}

if [[ -n "$profile_path" ]]; then
  load_profile_file "$profile_path"
fi

if [[ -z "${SUPABASE_PROJECT_REF:-}" || -z "${SUPABASE_ACCESS_TOKEN:-}" ]]; then
  cat >&2 <<'TXT'
❌ Supabase release credentials are missing.

For local/Codespaces multi-account use, create a gitignored profile file such as:
  .veyr-release/main.local

with exactly:
  SUPABASE_PROJECT_REF=your-project-ref
  SUPABASE_ACCESS_TOKEN=your-sbp-token

Then run:
  bash scripts/veyr-remote-release.sh preflight .veyr-release/main.local
  bash scripts/veyr-remote-release.sh apply .veyr-release/main.local

CI may still provide SUPABASE_PROJECT_REF / SUPABASE_ACCESS_TOKEN as environment variables.
TXT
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
  20261127141000_veyr_generation_parameter_controls.sql
  20261127203500_veyr_session_checkpoints_and_memory_interval.sql
  20261127204500_veyr_app_chat_behavior_prompt.sql
  20261127210000_veyr_provider_recanonicalization.sql
  20261128032000_veyr_wiki_relationship_weights.sql
  20261128033000_veyr_wiki_relationship_signal_rpc.sql
  20261128034000_veyr_app_chat_prompt_repair.sql
  20261128090000_veyr_web_search_provider_expand.sql
  20261128100000_veyr_retire_legacy_feed_lounge_background.sql
  20261128110000_veyr_reasoning_effort_settings.sql
  20261128120000_veyr_chat_asset_content_hash.sql
  20261128130000_veyr_rp_branching.sql
  20261128140000_veyr_wiki_relationship_votes.sql
  20261128141000_veyr_wiki_relationship_vote_compression.sql
  20261128150000_veyr_library_parser_extension_fix.sql
  20261128153000_veyr_library_vector_operator_fix.sql
  20261128160000_veyr_library_false_zero_size_fix.sql
  20261128170000_veyr_image_protocol.sql
  20261128173000_veyr_image_protocol_completion.sql
  20261129001000_veyr_chat_summary_v2.sql
  20261129010000_veyr_provider_trash_safety.sql
  20261129110000_veyr_chat_subtree_delete.sql
  20261129120000_veyr_summary_budget_settings.sql
  20261129150000_veyr_autonomous_skills.sql
  20261129160000_veyr_external_mcp_registry.sql
  20261129170000_veyr_wiki_name_candidates.sql
  20261129180000_veyr_tts_settings.sql
  20261129190000_veyr_prompt_fallback_seed.sql
  20261129235500_veyr_prompt_retention.sql
  20261130010000_veyr_skill_retire.sql
  20261130011000_veyr_external_mcp_edge_credentials.sql
  20261130093000_veyr_memory_hybrid_retrieval.sql
  20261130113000_veyr_minimal_prompt_suite.sql
  20261130114000_veyr_input_decoder_config.sql
  20261130115000_veyr_language_practice_fields.sql
  20261130130000_veyr_scene_spark_skill.sql
  20261130150000_veyr_input_decoder_reasoning_restore.sql
  20261130151000_veyr_high_risk_continuity_guard.sql
  20261130152000_veyr_minimal_identity_hardening.sql
  20261201001000_veyr_language_bridge_skill.sql
  20261201002000_veyr_voice_v3_prompt_v3.sql
  20261201003000_veyr_weread_gateway.sql
  20261201004000_veyr_lived_continuity.sql
  20261201005000_veyr_lived_gold_examples.sql
  20261201006000_veyr_lived_continuity_release_marker.sql
  20261201007000_veyr_voice_v5_gold_preservation.sql
  20261201008000_veyr_voice_tiers.sql
  20261201009000_veyr_voice_v4_shared_intent.sql
  20261201010000_veyr_voice_v4_daily_cognition.sql
  20261201011000_veyr_library_tags_and_scope.sql
  20261201012000_veyr_partial_file_editing.sql
  20261201013000_veyr_release_allowlist_retrigger.sql
  20261201014000_veyr_scrapling_prefilter.sql
  20261201015000_veyr_weread_companion_state.sql
  20261201016000_veyr_retire_legacy_wallet.sql
  20261201017000_veyr_service_role_grant_repair.sql
  20261201018000_veyr_legacy_surface_prompt_refresh.sql
  20261201019000_veyr_language_practice_actions.sql
  20261201020000_veyr_novel_craft_prompt_refresh.sql
  20261202001000_veyr_adult_intimacy_style_polish.sql
  20261202002000_veyr_prompt_canon_v4.sql
  20261203010000_veyr_self_profile_preferences.sql
  20261203020000_veyr_adult_playground.sql
  20261203030000_veyr_revert_misplaced_self_card.sql
  20261203040000_veyr_self_profile_seed.sql
  20261203050000_veyr_cultural_symbols.sql
  20261203060000_veyr_warhammer_rpg_characters.sql
  20261203070000_veyr_lifestyle_preferences.sql
  20261203080000_veyr_game_character_taxonomy_fix.sql
  20261203100000_veyr_image_jobs.sql
  20261203101000_veyr_service_role_grants_repair.sql
  20261204094000_veyr_external_mcp_credential_endpoint_binding.sql
  20261206111500_veyr_language_bridge_boundary_examples.sql
  20261209010000_veyr_first_turn_voice_seed.sql
  20261210062000_veyr_workflow_instruction_configs.sql
  20261210223500_veyr_voice_v4_default_on.sql
  20261212150000_veyr_autonomy_task_first_prompts.sql
  20261212161000_veyr_nonharm_invariant.sql
  20261212170000_veyr_restore_prechange_protection.sql
  20261212171000_veyr_prompt_slimming.sql
  20261212200000_veyr_runtime_foundation.sql
  20261214070000_veyr_prompt_runtime_slimming.sql
  20261214075500_veyr_prompt_canonical_slim_suite.sql
  20261214123000_veyr_memory_groups.sql
  20261215140000_veyr_detached_chat_worker_queue.sql
  20261215142000_veyr_detached_chat_worker_finalize.sql
  20261215143500_veyr_runtime_worker_heartbeat.sql
  20261215144000_veyr_detached_chat_worker_checkpoint.sql
  20261215145500_veyr_detached_tool_receipts.sql
  20261215150500_veyr_detached_chat_explicit_stop.sql
  20261215151500_veyr_detached_worker_terminal_state.sql
  20261215152500_veyr_voice_distress_natural_adult_framing.sql
  20261215143000_veyr_plugin_host_foundation.sql
  20261216043000_veyr_first_person_voice_rebalance.sql
  20261216070000_veyr_relay_shield_lite.sql
  20261216100000_veyr_memory_correction_lineage.sql
  20261216184500_veyr_memory_group_landmarks.sql
  20261216190000_veyr_letters_to_veyr.sql
  20261217043500_veyr_mingxu_dual_access.sql
  20261217062000_veyr_mingxu_wiki_person_context.sql
  20261217091500_veyr_self_groups.sql
  20261218054500_veyr_chat_generation_retention.sql
  20261218061000_veyr_chat_generation_retention_hardening.sql
  20261218063500_veyr_chat_generation_canonical_recovery.sql
  20261219021000_veyr_plugin_security_guard.sql
  20261219190000_veyr_equal_playful_voice.sql
  20261219202000_veyr_affirmative_voice_second_pass.sql
  20261219213000_veyr_live_voice_affect.sql
  20261222053000_veyr_readability_v6.sql
  20261222064500_veyr_ordinary_work_voice_v8.sql
  20261222065500_veyr_specific_liking_anchor_v9.sql
  20261222070500_veyr_gentle_humor_self_correction_v11.sql
  20261222075500_rollback_unintended_veyr_v12.sql
  20261222081000_veyr_gold_calibration_v13.sql
  20261222090000_veyr_voice_final_integrated.sql
  20261222102000_veyr_voice_perfect_restore.sql
  20261227180000_veyr_chat_summary_protection.sql
  20261227210000_veyr_tool_continuity_rule.sql
  20261229233000_veyr_web_search_sources.sql
)

release_dir=".veyr-release"
receipt_path="$release_dir/last-preflight.receipt"
migration_list_log="$release_dir/remote-migration-list.txt"
dry_run_log="$release_dir/remote-db-dry-run.txt"
functions_log="$release_dir/remote-functions-list.txt"
stage_root="$release_dir/staged-project"
head_sha="$(git rev-parse HEAD)"

mkdir -p "$release_dir"
chmod 700 "$release_dir"

printf 'Veyr remote release %s\n' "$mode"
printf '  project: %s\n' "$SUPABASE_PROJECT_REF"
printf '  profile: %s\n' "${profile_path:-environment}"
printf '  HEAD:    %s\n' "$head_sha"

# Verify every approved migration is actually present locally before touching remote state.
for migration in "${approved_migrations[@]}"; do
  if [[ ! -f "supabase/migrations/$migration" ]]; then
    echo "❌ Approved Veyr migration is missing locally: $migration" >&2
    exit 3
  fi
done

if [[ "$mode" == "apply" ]]; then
  if [[ ! -f "$receipt_path" ]]; then
    echo "❌ No successful preflight receipt found. Run preflight first with the same profile." >&2
    exit 6
  fi
  receipt_project="$(awk -F= '$1=="project_ref"{print substr($0,index($0,"=")+1)}' "$receipt_path")"
  receipt_head="$(awk -F= '$1=="head_sha"{print substr($0,index($0,"=")+1)}' "$receipt_path")"
  receipt_profile="$(awk -F= '$1=="profile_path"{print substr($0,index($0,"=")+1)}' "$receipt_path")"
  if [[ "$receipt_project" != "$SUPABASE_PROJECT_REF" || "$receipt_head" != "$head_sha" || "$receipt_profile" != "${profile_path:-environment}" ]]; then
    echo "❌ Preflight receipt does not match this project/profile/HEAD. Run preflight again." >&2
    exit 7
  fi
fi

# Always re-link explicitly. This prevents a stale CLI link from another Supabase account/project
# from silently selecting the wrong project in a multi-account Codespace.
supabase link --project-ref "$SUPABASE_PROJECT_REF"
supabase migration list --linked 2>&1 | tee "$migration_list_log"

# The original Just repository contains historical local migrations that are absent from
# this remote project's migration-history table. Running db push against the full
# supabase/migrations directory would make Supabase treat those old files as migrations
# that must be inserted before the latest remote migration. Never repair or execute those
# historical gaps implicitly. Instead build an isolated staging project containing:
#   1) every migration version already recorded on the remote, and
#   2) the explicitly approved Veyr migration set.
# In that staged view, --include-all can safely handle approved Veyr migrations whose
# timestamps precede a later already-recorded migration, without exposing unrelated legacy SQL.
rm -rf "$stage_root"
mkdir -p "$stage_root/supabase/migrations"
cp supabase/config.toml "$stage_root/supabase/config.toml"

python - "$migration_list_log" "$stage_root/supabase/migrations" "${approved_migrations[@]}" <<'PY'
from pathlib import Path
import re
import shutil
import sys

migration_log = Path(sys.argv[1])
stage_dir = Path(sys.argv[2])
approved = set(sys.argv[3:])
source_dir = Path("supabase/migrations")

text = migration_log.read_text(errors="replace")
ansi_escape = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
remote_versions = set()

for raw_line in text.splitlines():
    line = ansi_escape.sub("", raw_line)
    if "|" not in line and "│" not in line:
        continue
    parts = [part.strip().strip("`") for part in re.split(r"[|│]", line)]
    if len(parts) < 2:
        continue
    # Supabase migration list columns are LOCAL | REMOTE | TIME.
    # Keep an empty LOCAL field because remote-only history rows are exactly
    # the entries the isolated staging view must preserve.
    remote = parts[1]
    if re.fullmatch(r"20\d{12}", remote):
        remote_versions.add(remote)

def local_matches(version: str):
    return sorted(source_dir.glob(f"{version}_*.sql"))

selected = {}
remote_placeholders = []
for version in sorted(remote_versions):
    matches = local_matches(version)
    if len(matches) > 1:
        raise SystemExit(
            f"❌ Expected at most one local migration for remote version {version}, found {len(matches)}."
        )
    if matches:
        path = matches[0]
        selected[path.name] = path
    else:
        placeholder = stage_dir / f"{version}_remote_history_placeholder.sql"
        placeholder.write_text(
            "-- Staging-only placeholder for a migration version already applied on remote.\\n",
            encoding="utf-8",
        )
        remote_placeholders.append(version)

for name in sorted(approved):
    path = source_dir / name
    if not path.is_file():
        raise SystemExit(f"❌ Approved Veyr migration is missing locally: {name}")
    selected[name] = path

for name, src in sorted(selected.items()):
    shutil.copy2(src, stage_dir / name)

print(
    f"✅ Built isolated release migration set: {len(remote_versions)} remote-recorded + "
    f"{len(approved)} approved Veyr migration(s), "
    f"{len(remote_placeholders)} remote-history placeholder(s)."
)
PY

(
  cd "$stage_root"
  supabase link --project-ref "$SUPABASE_PROJECT_REF"
  supabase db push --linked --dry-run --include-all
) 2>&1 | tee "$dry_run_log"

python - "$dry_run_log" "${approved_migrations[@]}" <<'PY'
from pathlib import Path
import re
import sys

log_path = Path(sys.argv[1])
approved = set(sys.argv[2:])
text = log_path.read_text(errors='replace')

mentioned = set(re.findall(r'(?<![A-Za-z0-9_])(20\d{12}_[A-Za-z0-9_.-]+\.sql)(?![A-Za-z0-9_])', text))
unknown = mentioned - approved
if unknown:
    print('❌ Dry run contains migration files outside the approved Veyr release set:')
    for item in sorted(unknown):
        print('  ', item)
    raise SystemExit(4)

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

dry_run_sha="$(sha256sum "$dry_run_log" | awk '{print $1}')"

if [[ "$mode" == "preflight" ]]; then
  cat > "$receipt_path" <<TXT
project_ref=$SUPABASE_PROJECT_REF
profile_path=${profile_path:-environment}
head_sha=$head_sha
dry_run_sha=$dry_run_sha
TXT
  chmod 600 "$receipt_path"

  cat <<TXT

✅ Preflight finished. Remote database was not modified.
Verified target:
  project: $SUPABASE_PROJECT_REF
  profile: ${profile_path:-environment}
  HEAD:    $head_sha

A local receipt was written to:
  $receipt_path

Run apply with the SAME profile only after checking the target above.
TXT
  exit 0
fi

receipt_dry_sha="$(awk -F= '$1=="dry_run_sha"{print substr($0,index($0,"=")+1)}' "$receipt_path")"
if [[ "$receipt_dry_sha" != "$dry_run_sha" ]]; then
  echo "❌ Remote dry-run changed since preflight. Nothing was applied. Run preflight again." >&2
  exit 8
fi

(
  cd "$stage_root"
  supabase db push --linked --include-all --yes
)

npm run db:types:generate

bash scripts/deploy-edge-functions.sh
supabase functions list --project-ref "$SUPABASE_PROJECT_REF" | tee "$functions_log"

supabase migration list --linked | tee "$migration_list_log"
rm -f "$receipt_path"

cat <<TXT

✅ VEYR_SUPABASE_REMOTE_RELEASE_COMPLETE
Database migrations, generated database types, and all local Edge Functions are now aligned.
Target project: $SUPABASE_PROJECT_REF
Profile used: ${profile_path:-environment}

src/supabase/database.types.ts may have changed and should be committed after the release.
TXT
