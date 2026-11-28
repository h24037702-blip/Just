-- Make Chat/RP summary output budgets user-configurable.
-- Existing effective values are preserved as defaults, but runtime no longer hard-codes them.

alter table public.user_settings
  add column if not exists chat_summary_max_tokens integer not null default 1800,
  add column if not exists rp_summary_max_tokens integer not null default 2800;

alter table public.user_settings
  drop constraint if exists user_settings_chat_summary_max_tokens_check,
  drop constraint if exists user_settings_rp_summary_max_tokens_check;

alter table public.user_settings
  add constraint user_settings_chat_summary_max_tokens_check
    check (chat_summary_max_tokens between 128 and 262144),
  add constraint user_settings_rp_summary_max_tokens_check
    check (rp_summary_max_tokens between 128 and 262144);

comment on column public.user_settings.chat_summary_max_tokens is
  'Maximum output tokens requested from the configured Summarizer for Chat summaries.';
comment on column public.user_settings.rp_summary_max_tokens is
  'Maximum output tokens requested from the configured Summarizer for RP summaries.';
