-- Repair Data API privileges for Veyr tables created after Supabase stopped
-- granting public-schema table privileges automatically.
-- This changes privileges only; it does not alter table structure, rows, or RLS.

grant select, insert, update, delete
  on table
    public.veyr_self_profiles,
    public.veyr_self_profile_versions,
    public.veyr_preferences,
    public.veyr_preference_evidence,
    public.adult_play_sessions,
    public.adult_play_events
  to service_role;
