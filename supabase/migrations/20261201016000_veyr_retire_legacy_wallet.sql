-- Retire the legacy gamified Wallet now that /wallet is the WeRead companion.
-- This is intentionally explicit and uses no CASCADE: if an unexpected live dependency
-- still exists, deployment must stop instead of deleting unrelated objects.

drop function if exists public.wallet_app_mutate(uuid, jsonb);
drop function if exists public.wallet_app_read();

drop function if exists public.complete_quest(uuid, text, uuid);
drop function if exists public.complete_quest(uuid, text);
drop function if exists public.exchange_points_to_coins(integer, uuid);
drop function if exists public.exchange_points_to_coins(integer);
drop function if exists public.spend_coins(numeric, text, uuid);
drop function if exists public.spend_coins(numeric, text);

drop view if exists public.wallet_balance;

drop table if exists public.wallet_transactions;
drop table if exists public.quests;

drop table if exists wallet_private.requests;
drop schema if exists wallet_private;
