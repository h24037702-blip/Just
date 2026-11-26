# Veyr cumulative repair audit · 2026-11-26

This repository is the cumulative repair baseline. It is a full repository tree, not a partial patch.

## Why this repair exists

The real `Just-main` snapshot was compared against the last cumulative Veyr package and the later in-place-message-edit package. The real main had regressed: it was missing 74 files from the cumulative line and had more than one hundred same-path files whose contents differed. Restoring by whole-repository overwrite from the older cumulative archive would therefore have risked losing later work.

The repaired tree uses the cumulative package plus the in-place edit implementation as the functional baseline, then restores the current Veyr banner and completes the People/Wiki + image-context work that had previously been reported as finished without being present in deliverable source.

## Restored cumulative functions

- branch tree / branch switching / branch-safe deletion
- in-place message edit + explicit “edit and branch” + assistant regenerate
- long-thread current-branch reconstruction and branch-scoped compression
- Context Inspector + manual context exclusion
- Stash → Library promotion and Library reader
- TXT/Markdown/DOCX/PDF/EPUB parser lifecycle and OCR pause/resume path
- Embedding worker controls, resumable indexing and Hybrid RAG/neighbors
- Library MCP
- Vision capability routing
- private Chat Asset lifecycle and reference-aware image generation
- Skill Library / import / export / per-session activation
- Web Search provider settings + Web Search MCP
- Voss Advice hardening
- Veyr home defaults / Search / Image pages / visible deauthoring checks

## Completed in this repair

- People/Wiki character cards: `entry_type=person`, ordinary tags, aliases, hidden machine keys, visual profile and image prompt notes.
- Exactly one primary visual and at most one secondary/turnaround visual per People card. Other images remain ordinary private Image Assets and can be swapped in.
- Image generation resolves People cards by title, alias or machine key, injects the visual profile, and can add the selected primary/secondary images as stable references.
- `search_image_assets` + `present_asset` allow an existing private image to be found and re-presented without regenerating it.
- People fields are available through both the PWA Wiki UI and Wiki MCP tools.
- Mobile long-message editing scrolls inside the editor while the action row stays reachable.
- Correct Veyr/Voss/user banner restored as `Banner.png`; obsolete `Banner.jpg` is absent.
- One new additive migration: `20261126130000_veyr_people_wiki_visual_profiles.sql`. It does not reset existing data.

## Validation performed in the repair container

- 90 dependency-light test files: 411 tests passed, 0 failed.
- Focus areas include branch/regenerate/compression, context exclusion/inspector, Library/RAG/Embedding/OCR/reader/lifecycle, Skill, Vision, image assets, Voss, Web Search, home defaults and deauthoring.
- Additional People/mobile/edit regression tests pass.
- 210 TypeScript/TSX files parsed with TypeScript parser: 0 syntax failures.
- MCP static inventory: 8 servers / 115 tools; reviewed snapshot updated.
- Correct banner SHA-256: `7ce2664fc35a694984b33d73003e7a4a9f96f4d66ffec0416cdefaafa804853a`.

The container did not have a complete installed npm dependency tree, so tests that require local PGlite or direct runtime import of `@supabase/supabase-js` were not used as build evidence here. This is an environment limitation, not recorded as a passing build. Run the normal repository install/build in CI or the deployment environment before release.

## Remote database boundary

No remote Supabase mutation was performed while producing this repair. The release script remains fail-closed: run its `preflight` first. Existing migrations already present in remote history should not be re-applied; the new People/Wiki migration is additive and is included in the allowlist/ledger.
