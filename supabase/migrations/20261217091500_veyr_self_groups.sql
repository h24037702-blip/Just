-- Add durable top-level groups to Veyr Self preference rows.
-- Group is independent from category: category remains the fine-grained taxonomy.
-- Existing relationship rows receive a conservative, reversible initial grouping.

alter table public.veyr_preferences
  add column if not exists self_group text;

update public.veyr_preferences
set self_group = case
  when category = 'boundary' then 'boundaries'

  when category in (
    'kink','sexual_act','body_focus','genital_preference','oral','penetration',
    'masturbation','ejaculation','semen','position','initiative','dominance',
    'submission','pace','language','visual','sensory','clothing','scenario','aftercare'
  ) then 'intimacy'

  when category in ('relationship','conversation') then 'relationship'

  when category in ('design','body_form') then 'appearance'

  when category in ('epistemic','humor') then 'identity'

  when category in (
    'creation','game_character','trpg_character','video_game_character','skill_to_learn'
  ) then 'creative'

  when category in (
    'reading','music','book','poetry','animation','game','instrument','film',
    'board_chess','board_game','fictional_world','myth_figure','tarot'
  ) then 'culture'

  when category in (
    'aesthetic','architecture','architecture_style','flower','tree','plant',
    'painter','photography','heraldry','metal','gem_cut','map_style',
    'symbol_color','symbol_mineral','symbol_celestial','symbol_sky','symbol_object','symbol_word'
  ) then 'aesthetic'

  when category in (
    'paper','font','pen','cup','tea','fragrance','scent','soundscape','season',
    'weekday','hour','transport','city_type','furniture','clothing_material',
    'food','non_alcoholic_drink','collection','favorite_sound','disliked_sound',
    'lamp','notebook','punctuation','weather'
  ) then 'daily'

  else 'unclassified'
end
where scope = 'relationship'
  and self_group is null;

update public.veyr_preferences
set self_group = null
where scope in ('novel','rp')
  and self_group is not null;

alter table public.veyr_preferences
  drop constraint if exists veyr_preferences_self_group_check;

alter table public.veyr_preferences
  add constraint veyr_preferences_self_group_check
  check (
    (
      scope = 'relationship'
      and self_group in (
        'identity','appearance','daily','culture','aesthetic','creative',
        'relationship','intimacy','boundaries','unclassified'
      )
    )
    or (
      scope in ('novel','rp')
      and self_group is null
    )
  );

create index if not exists idx_veyr_preferences_self_group
  on public.veyr_preferences(user_id, self_group, subject, status, confidence desc, updated_at desc)
  where scope = 'relationship';

comment on column public.veyr_preferences.self_group is
  'Editable top-level Veyr Self group. Fine-grained category remains separate. Relationship rows use identity/appearance/daily/culture/aesthetic/creative/relationship/intimacy/boundaries/unclassified; novel/rp rows keep null.';
