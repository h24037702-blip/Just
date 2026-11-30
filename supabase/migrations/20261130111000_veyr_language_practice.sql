-- Reuse the existing Snacks post/reply storage for Language Practice.
-- Existing rows become free_write exercises; no content is moved or deleted.

alter table public.snack_posts
  add column if not exists exercise_mode text not null default 'free_write',
  add column if not exists assist_type text null;

do $constraints$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.snack_posts'::regclass
      and conname = 'snack_posts_exercise_mode_check'
  ) then
    alter table public.snack_posts
      add constraint snack_posts_exercise_mode_check
      check (exercise_mode in ('random_word', 'themed_word', 'word_finding', 'free_write'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.snack_posts'::regclass
      and conname = 'snack_posts_assist_type_check'
  ) then
    alter table public.snack_posts
      add constraint snack_posts_assist_type_check
      check (
        assist_type is null
        or assist_type in ('sentence', 'word', 'knowledge', 'register', 'imagery', 'usage')
      );
  end if;
end
$constraints$;

comment on column public.snack_posts.exercise_mode is
  'Language Practice mode. Legacy Snacks rows are preserved as free_write.';
comment on column public.snack_posts.assist_type is
  'Optional single Language Practice assistance focus; null means general response.';
