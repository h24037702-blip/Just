-- Expand Language Practice assist_type from the old diagnostic-style focuses
-- into optional action modes while retaining all historical values.

alter table public.snack_posts
  drop constraint if exists snack_posts_assist_type_check;

alter table public.snack_posts
  alter column assist_type set default 'auto';

alter table public.snack_posts
  add constraint snack_posts_assist_type_check
  check (
    assist_type in (
      'auto',
      'preserve',
      'diverge',
      'expand',
      'compress',
      'contrast',
      'literary',
      'ground',
      'sentence',
      'word',
      'knowledge',
      'tone',
      'imagery',
      'usage'
    )
  ) not valid;

alter table public.snack_posts validate constraint snack_posts_assist_type_check;

comment on column public.snack_posts.assist_type is
  'Optional Language Practice action mode. New values describe how to help this turn; legacy diagnostic-style values remain readable.';
