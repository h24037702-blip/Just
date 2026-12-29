import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(path, 'utf8')

const CURRENT_VEYR_MIGRATIONS = [
  '20261125100000_veyr_retrieval_foundation.sql',
  '20261125100500_veyr_library_storage.sql',
  '20261125101000_veyr_model_capabilities.sql',
  '20261125101500_veyr_text_retrieval.sql',
  '20261125102000_veyr_embedding_status.sql',
  '20261125102500_veyr_parse_jobs.sql',
  '20261125103000_veyr_library_external_storage.sql',
  '20261125103500_veyr_library_provider_uniqueness.sql',
  '20261125104000_veyr_library_register.sql',
  '20261125104500_veyr_chat_continuity.sql',
  '20261125105000_veyr_chat_branch_append.sql',
  '20261125105500_veyr_chat_branch_switch.sql',
  '20261125106000_veyr_chat_safe_delete.sql',
  '20261125106500_veyr_chat_search_cjk.sql',
  '20261125107000_veyr_chat_archive_service_context.sql',
  '20261125107500_veyr_voss_advice.sql',
  '20261125107600_veyr_chat_assets.sql',
  '20261125107700_veyr_image_settings.sql',
  '20261125107800_veyr_provider_canonicalization.sql',
  '20261125107900_veyr_release_hardening.sql',
  '20261125108000_veyr_owner_policy_hardening.sql',
  '20261126073000_veyr_embedding_worker_control.sql',
  '20261126080000_veyr_hybrid_retrieval.sql',
  '20261126090000_veyr_context_exclusion.sql',
  '20261126091000_veyr_skill_library.sql',
  '20261126092000_veyr_web_search.sql',
  '20261126103000_veyr_parser_upgrade_reset.sql',
  '20261126110000_veyr_library_lifecycle.sql',
  '20261126123000_veyr_voss_advice_hardening.sql',
  '20261126130000_veyr_people_wiki_visual_profiles.sql',
  '20261127070000_veyr_visible_provider_keys_and_model_roles.sql',
  '20261127071000_veyr_model_roles_expand.sql',
  '20261127083500_veyr_model_catalog_error_transparency.sql',
  '20261127095500_veyr_chat_append_rpc_restore.sql',
  '20261127102500_veyr_chat_schema_bridge.sql',
  '20261127103500_veyr_chat_branch_rpc_bridge.sql',
  '20261127141000_veyr_generation_parameter_controls.sql',
  '20261127203500_veyr_session_checkpoints_and_memory_interval.sql',
  '20261127204500_veyr_app_chat_behavior_prompt.sql',
  '20261127210000_veyr_provider_recanonicalization.sql',
  '20261128032000_veyr_wiki_relationship_weights.sql',
  '20261128033000_veyr_wiki_relationship_signal_rpc.sql',
  '20261128034000_veyr_app_chat_prompt_repair.sql',
  '20261128090000_veyr_web_search_provider_expand.sql',
  '20261128100000_veyr_retire_legacy_feed_lounge_background.sql',
  '20261128110000_veyr_reasoning_effort_settings.sql',
  '20261128120000_veyr_chat_asset_content_hash.sql',
  '20261128130000_veyr_rp_branching.sql',
  '20261128140000_veyr_wiki_relationship_votes.sql',
  '20261128141000_veyr_wiki_relationship_vote_compression.sql',
  '20261128150000_veyr_library_parser_extension_fix.sql',
  '20261128153000_veyr_library_vector_operator_fix.sql',
  '20261128160000_veyr_library_false_zero_size_fix.sql',
  '20261128170000_veyr_image_protocol.sql',
  '20261128173000_veyr_image_protocol_completion.sql',
  '20261129001000_veyr_chat_summary_v2.sql',
  '20261129010000_veyr_provider_trash_safety.sql',
  '20261129110000_veyr_chat_subtree_delete.sql',
  '20261129120000_veyr_summary_budget_settings.sql',
  '20261129150000_veyr_autonomous_skills.sql',
  '20261129160000_veyr_external_mcp_registry.sql',
  '20261129170000_veyr_wiki_name_candidates.sql',
  '20261129180000_veyr_tts_settings.sql',
  '20261129190000_veyr_prompt_fallback_seed.sql',
  '20261129235500_veyr_prompt_retention.sql',
  '20261130010000_veyr_skill_retire.sql',
  '20261130011000_veyr_external_mcp_edge_credentials.sql',
  '20261130093000_veyr_memory_hybrid_retrieval.sql',
  '20261130113000_veyr_minimal_prompt_suite.sql',
  '20261130114000_veyr_input_decoder_config.sql',
  '20261130115000_veyr_language_practice_fields.sql',
  '20261130130000_veyr_scene_spark_skill.sql',
  '20261130150000_veyr_input_decoder_reasoning_restore.sql',
  '20261130151000_veyr_high_risk_continuity_guard.sql',
  '20261130152000_veyr_minimal_identity_hardening.sql',
  '20261201001000_veyr_language_bridge_skill.sql',
  '20261201002000_veyr_voice_v3_prompt_v3.sql',
  '20261201003000_veyr_weread_gateway.sql',
  '20261201004000_veyr_lived_continuity.sql',
  '20261201005000_veyr_lived_gold_examples.sql',
  '20261201006000_veyr_lived_continuity_release_marker.sql',
  '20261201007000_veyr_voice_v5_gold_preservation.sql',
  '20261201008000_veyr_voice_tiers.sql',
  '20261201009000_veyr_voice_v4_shared_intent.sql',
  '20261201010000_veyr_voice_v4_daily_cognition.sql',
  '20261201011000_veyr_library_tags_and_scope.sql',
  '20261201012000_veyr_partial_file_editing.sql',
  '20261201013000_veyr_release_allowlist_retrigger.sql',
  '20261201014000_veyr_scrapling_prefilter.sql',
  '20261201015000_veyr_weread_companion_state.sql',
  '20261201016000_veyr_retire_legacy_wallet.sql',
  '20261201017000_veyr_service_role_grant_repair.sql',
  '20261201018000_veyr_legacy_surface_prompt_refresh.sql',
  '20261201019000_veyr_language_practice_actions.sql',
  '20261201020000_veyr_novel_craft_prompt_refresh.sql',
  '20261202001000_veyr_adult_intimacy_style_polish.sql',
  '20261202002000_veyr_prompt_canon_v4.sql',
  '20261203010000_veyr_self_profile_preferences.sql',
  '20261203020000_veyr_adult_playground.sql',
  '20261203030000_veyr_revert_misplaced_self_card.sql',
  '20261203040000_veyr_self_profile_seed.sql',
  '20261203050000_veyr_cultural_symbols.sql',
  '20261203060000_veyr_warhammer_rpg_characters.sql',
  '20261203070000_veyr_lifestyle_preferences.sql',
  '20261203080000_veyr_game_character_taxonomy_fix.sql',
  '20261203100000_veyr_image_jobs.sql',
  '20261203101000_veyr_service_role_grants_repair.sql',
  '20261204094000_veyr_external_mcp_credential_endpoint_binding.sql',
  '20261206111500_veyr_language_bridge_boundary_examples.sql',
  '20261209010000_veyr_first_turn_voice_seed.sql',
  '20261210062000_veyr_workflow_instruction_configs.sql',
  '20261210223500_veyr_voice_v4_default_on.sql',
  '20261212150000_veyr_autonomy_task_first_prompts.sql',
  '20261212161000_veyr_nonharm_invariant.sql',
  '20261212170000_veyr_restore_prechange_protection.sql',
  '20261212171000_veyr_prompt_slimming.sql',
  '20261212200000_veyr_runtime_foundation.sql',
  '20261214070000_veyr_prompt_runtime_slimming.sql',
  '20261214075500_veyr_prompt_canonical_slim_suite.sql',
  '20261214123000_veyr_memory_groups.sql',
  '20261215140000_veyr_detached_chat_worker_queue.sql',
  '20261215142000_veyr_detached_chat_worker_finalize.sql',
  '20261215143000_veyr_plugin_host_foundation.sql',
  '20261215143500_veyr_runtime_worker_heartbeat.sql',
  '20261215144000_veyr_detached_chat_worker_checkpoint.sql',
  '20261215145500_veyr_detached_tool_receipts.sql',
  '20261215150500_veyr_detached_chat_explicit_stop.sql',
  '20261215151500_veyr_detached_worker_terminal_state.sql',
  '20261215152500_veyr_voice_distress_natural_adult_framing.sql',
  '20261216043000_veyr_first_person_voice_rebalance.sql',
  '20261216070000_veyr_relay_shield_lite.sql',
  '20261216100000_veyr_memory_correction_lineage.sql',
  '20261216184500_veyr_memory_group_landmarks.sql',
  '20261216190000_veyr_letters_to_veyr.sql',
  '20261217043500_veyr_mingxu_dual_access.sql',
  '20261217062000_veyr_mingxu_wiki_person_context.sql',
  '20261217091500_veyr_self_groups.sql',
  '20261218054500_veyr_chat_generation_retention.sql',
  '20261218061000_veyr_chat_generation_retention_hardening.sql',
  '20261218063500_veyr_chat_generation_canonical_recovery.sql',
  '20261219021000_veyr_plugin_security_guard.sql',
  '20261219190000_veyr_equal_playful_voice.sql',
  '20261219202000_veyr_affirmative_voice_second_pass.sql',
  '20261219213000_veyr_live_voice_affect.sql',
  '20261222053000_veyr_readability_v6.sql',
  '20261222064500_veyr_ordinary_work_voice_v8.sql',
  '20261222065500_veyr_specific_liking_anchor_v9.sql',
  '20261222070500_veyr_gentle_humor_self_correction_v11.sql',
  '20261222081000_veyr_gold_calibration_v13.sql',
  '20261222090000_veyr_voice_final_integrated.sql',
  '20261222102000_veyr_voice_perfect_restore.sql',
  '20261227180000_veyr_chat_summary_protection.sql',
  '20261227210000_veyr_tool_continuity_rule.sql',
  '20261229233000_veyr_web_search_sources.sql',
]

test('Edge CI holds deployment whenever a Veyr migration changed', () => {
  const workflow = read('.github/workflows/deploy-edge-functions.yml')
  assert.match(workflow, /Detect Veyr migration changes/u)
  assert.match(workflow, /migration_changes\.outputs\.changed != 'true'/u)
  assert.match(workflow, /supabase\/migrations\/\*_veyr_\*\.sql/u)
  assert.match(workflow, /\[0-9\]\{14\}_veyr_/u)
  assert.match(workflow, /github\.event\.before/u)
  assert.doesNotMatch(workflow, /20261125\*_veyr_|20261126\*_veyr_|20261127\*_veyr_/u)
})

test('complete Veyr remote release allowlist matches every current Veyr migration', () => {
  const release = read('scripts/veyr-remote-release.sh')
  const actual = fs.readdirSync('supabase/migrations')
    .filter((name) => /^20\d{12}_veyr_.*\.sql$/u.test(name))
    .sort()
  assert.deepEqual(actual, [...CURRENT_VEYR_MIGRATIONS].sort())
  for (const migration of CURRENT_VEYR_MIGRATIONS) {
    assert.match(release, new RegExp(migration.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'u'))
  }
})

test('remote release is fail-closed, supports preflight, and one apply aligns DB types plus Edge', () => {
  const release = read('scripts/veyr-remote-release.sh')
  assert.match(release, /db push --linked --dry-run/u)
  assert.match(release, /unknown = mentioned - approved/u)
  assert.match(release, /mode.*preflight/u)
  assert.match(release, /db push --linked --include-all --yes/u)
  assert.match(release, /npm run db:types:generate/u)
  assert.match(release, /bash scripts\/deploy-edge-functions\.sh/u)
  const deploy = read('scripts/deploy-edge-functions.sh')
  assert.match(deploy, /functions deploy --use-api/u)
  assert.match(release, /VEYR_SUPABASE_REMOTE_RELEASE_COMPLETE/u)
})

test('old Batch02 release entrypoint delegates to the complete remote release', () => {
  const legacy = read('scripts/veyr-batch02-remote-release.sh')
  assert.match(legacy, /veyr-remote-release\.sh/u)
  assert.doesNotMatch(legacy, /20261126073000/u)
})


test('remote release profiles are multi-account safe and require a matching preflight receipt', () => {
  const release = read('scripts/veyr-remote-release.sh')
  const ignore = read('.gitignore')
  assert.match(ignore, /\.veyr-release\//u)
  assert.match(release, /profile_path/u)
  assert.match(release, /SUPABASE_PROJECT_REF\|SUPABASE_ACCESS_TOKEN/u)
  assert.match(release, /last-preflight\.receipt/u)
  assert.match(release, /receipt_project/u)
  assert.match(release, /receipt_head/u)
  assert.match(release, /receipt_profile/u)
  assert.match(release, /Remote dry-run changed since preflight/u)
  assert.match(release, /supabase link --project-ref "\$SUPABASE_PROJECT_REF"/u)
})


test('remote release prefers repository-pinned Supabase CLI for direct bash use', () => {
  const release = read('scripts/veyr-remote-release.sh')
  assert.match(release, /node_modules\/\.bin/u)
  assert.match(release, /command -v supabase/u)
  assert.match(release, /Run npm install \(or npm ci\)/u)
})


test('remote release isolates approved Veyr migrations from legacy local history gaps', () => {
  const release = read('scripts/veyr-remote-release.sh')
  assert.match(release, /staged-project/u)
  assert.match(release, /remote_versions/u)
  assert.match(release, /approved Veyr migration set/u)
  assert.match(release, /db push --linked --dry-run --include-all/u)
  assert.match(release, /db push --linked --include-all --yes/u)
  assert.doesNotMatch(release, /supabase db push --linked --yes\n/u)
})


test('isolated release parses the Remote column and preserves remote-only history versions', () => {
  const release = read('scripts/veyr-remote-release.sh')
  assert.match(release, /remote = parts\[1\]/u)
  assert.doesNotMatch(release, /remote = parts\[2\]/u)
  assert.match(release, /remote_history_placeholder\.sql/u)
  assert.match(release, /remote-history placeholder/u)
  assert.match(release, /already applied on remote/u)
})


test('remote migration parser matches real timestamps and captures Supabase stderr', () => {
  const release = read('scripts/veyr-remote-release.sh')
  assert.ok(release.includes('re.fullmatch(r"20\\d{12}", remote)'))
  assert.ok(!release.includes('re.fullmatch(r"20\\\\d{12}", remote)'))
  assert.ok(release.includes('ansi_escape = re.compile(r"\\x1b\\[[0-9;]*[A-Za-z]")'))
  assert.match(release, /migration list --linked 2>&1 \| tee/u)
  assert.match(release, /\) 2>&1 \| tee "\$dry_run_log"/u)
})
