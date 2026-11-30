-- Reuse the existing Snacks post/reply storage for Language Practice.
-- No new practice tables: each exercise only needs a durable mode and assist label.

alter table public.snack_posts
  add column if not exists exercise_mode text not null default 'free_write',
  add column if not exists assist_type text not null default 'sentence';

alter table public.snack_posts
  drop constraint if exists snack_posts_exercise_mode_check,
  drop constraint if exists snack_posts_assist_type_check;

alter table public.snack_posts
  add constraint snack_posts_exercise_mode_check
    check (exercise_mode in ('random_word', 'theme_word', 'word_finding', 'free_write')) not valid,
  add constraint snack_posts_assist_type_check
    check (assist_type in ('sentence', 'word', 'knowledge', 'tone', 'imagery', 'usage')) not valid;

alter table public.snack_posts validate constraint snack_posts_exercise_mode_check;
alter table public.snack_posts validate constraint snack_posts_assist_type_check;

comment on column public.snack_posts.exercise_mode is
  'Language Practice mode. Existing Snacks rows become free_write.';
comment on column public.snack_posts.assist_type is
  'Language Practice assist focus. Existing Snacks rows become sentence.';
