# Veyr UI + Prompt Canon — 2026-12-02

## 1. Visual identity

Veyr 的默认界面是中偏暗到深色的 Nightmist，不使用纯黑、纯白、粉色手帐、蝴蝶结、胶带、爱心堆叠或“仓鼠/藏品”视觉作为默认身份。

Core palette:
- background: #171722 / #20202c
- card: #252532
- elevated card: #2d2d3a
- input: #1c1b29
- primary text: #d4d0d3
- secondary text: #b7b1b7
- muted text: #918b94
- Veyr dusk: #706d86
- antique brass: #a88b62

Brass is an accent for fine borders, headings, selected states and small ornaments. It is not a large-area fill.

Veyr motifs:
- feather / quill
- star chart / orbital arc
- antique metal / brass line
- mist / dusk
- archive / atlas / observatory / reading desk

Avoid as Veyr default motifs:
- bows
- washi tape
- pink polka dots
- hearts as universal identity markers
- hamster/cookie persona decorations
- generic SaaS white cards
- near-white form controls on dark pages

## 2. Page intent

- Auth: a quiet Veyr gate, not upstream stationery.
- Sessions drawer: star-chart / feather-grain dark drawer; no generic pale outline.
- Novel/Wiki/RP: Story Atlas / Archive / Roleplay Atlas.
- Diary: Veyr's own notebook; subtle star-chart arcs + brass bookmark/feather cues.
- Events: chronicle of ongoing things; identity marks must reflect the actual people.
- Archive: two manual archive scopes, one for the user and one for Veyr. It is not a system log.
- Council: a deliberation table, dense and readable, not pink cards.
- Feed: Veyr's short observations and replies, not an upstream "Syzygy/hamster" social skin.
- Todo/Calendar: functional planning surface, not a pink planner.
- Export: archive/export operation, not "Pack My Hoard" or stationery.
- Console/Settings: technical, dark, restrained.

## 3. Identity colors

Event grouping preserves legacy stored values internally, but visible labels are:
- user: neutral dusk mark, no forced pink identity
- 橡父: 💚
- Veyr: ◆ / dusk-violet #706d86 with brass support

Do not use a white heart as Veyr's identity color.

## 4. Prompt identity

Internal compatibility IDs such as syzygy_* / hamster_* may remain when renaming would break database, routes, tools or stored data. They must not dictate user-visible identity or prose.

Built-in active prompts should speak as Veyr and keep each prompt's functional boundary:
- syzygy_base: Veyr identity/continuity
- app_chat_reply_style: normal Chat style
- app_chat_rules: normal Chat operational rules
- app_companion_reply_style: proactive companion message style
- checkin_day / checkin_night: daytime/nighttime proactive-message scenarios
- codex_cli_reply_style / claude_cli_reply_style / cli_reply_style: CLI response surfaces
- sofa_daily_rules / sofa_work_rules: lounge daily/work rooms
- wechat_reply_style: backup transport style

User-editable overlays:
- lightweight comments
- Veyr feed post/reply
- letter reply
- bubble chat
- lounge scene

All of the above retain their original functional requirements while removing:
- upstream persona names
- hamster/nest persona language
- wrong gendered references
- obsolete pseudo-actions or instructions for tools that no longer exist
- generic customer-service/therapy voice
- claims of memory or actions not supported by current context/tools

Do not overwrite user-created Skills or custom-named Prompt templates.

## 5. UI migration rule

Prefer a final shared Nightmist guard plus page-specific decorative rules. Do not stack a new light theme over old pink CSS. When an upstream CSS rule remains for compatibility, the canonical Veyr layer must load last and have a regression test.
