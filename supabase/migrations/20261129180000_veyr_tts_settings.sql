-- Owner-visible ElevenLabs voice/model preferences. API keys remain Edge secrets.

create table if not exists public.veyr_tts_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  voice_id text not null default 'mxxVX9LuDFex3uRhDTkw',
  voice_name text not null default 'Vellum Hush',
  saved_voices jsonb not null default '[{"id":"mxxVX9LuDFex3uRhDTkw","name":"Vellum Hush"}]'::jsonb,
  model_id text not null default 'eleven_flash_v2_5',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint veyr_tts_settings_voice_id_check check (voice_id ~ '^[A-Za-z0-9_-]{10,80}$'),
  constraint veyr_tts_settings_voice_name_check check (char_length(btrim(voice_name)) between 1 and 80),
  constraint veyr_tts_settings_saved_voices_check check (
    jsonb_typeof(saved_voices) = 'array' and jsonb_array_length(saved_voices) between 1 and 32
  ),
  constraint veyr_tts_settings_model_check check (
    model_id in ('eleven_flash_v2_5', 'eleven_turbo_v2_5', 'eleven_multilingual_v2')
  )
);

alter table public.veyr_tts_settings enable row level security;
drop policy if exists veyr_tts_settings_owner_all on public.veyr_tts_settings;
create policy veyr_tts_settings_owner_all
on public.veyr_tts_settings for all to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

revoke all on table public.veyr_tts_settings from public, anon;
grant select, insert, update on table public.veyr_tts_settings to authenticated;
grant all on table public.veyr_tts_settings to service_role;
