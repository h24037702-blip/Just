-- Release-pipeline retrigger after the Library tag + partial-edit migrations were
-- added without extending scripts/veyr-remote-release.sh's explicit allowlist.
-- Intentionally schema-neutral: the pending 011000 / 012000 migrations carry
-- the actual changes. Keeping this migration additive safely re-triggers the
-- main database workflow after the allowlist is repaired.

do $$
begin
  -- No-op marker. The migration exists only to create a new approved release
  -- event and leave an auditable reason in migration history.
  perform 1;
end
$$;
