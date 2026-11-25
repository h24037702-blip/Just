-- Veyr release hardening: remove legacy fixed-owner RLS shortcuts and wallet RPC trust.
-- Safe for existing deployments: policies/functions are replaced in place.

-- Legacy single-owner policies used a literal UUID placeholder. Keep the tables
-- owner-scoped by the actual authenticated user so a forgotten placeholder
-- replacement cannot expose or strand rows.
DROP POLICY IF EXISTS "Allow all for owner" ON public.checkin_logs;
CREATE POLICY "checkin_logs_own" ON public.checkin_logs
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS frontend_read_current_context_snapshot ON public.current_context_snapshot;
CREATE POLICY frontend_read_current_context_snapshot ON public.current_context_snapshot
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS frontend_read_daily_status_digest ON public.daily_status_digest;
CREATE POLICY frontend_read_daily_status_digest ON public.daily_status_digest
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS frontend_read_ideas ON public.ideas;
CREATE POLICY frontend_read_ideas ON public.ideas
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS frontend_read_print_capsules ON public.print_capsules;
CREATE POLICY frontend_read_print_capsules ON public.print_capsules
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "Allow all for owner" ON public.quests;
CREATE POLICY "quests_own" ON public.quests
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS frontend_read_scheduled_wakeup ON public.scheduled_wakeup;
CREATE POLICY frontend_read_scheduled_wakeup ON public.scheduled_wakeup
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "Users can manage own todo_categories" ON public.todo_categories;
CREATE POLICY "Users can manage own todo_categories" ON public.todo_categories
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "Users can manage own todos" ON public.todos;
CREATE POLICY "Users can manage own todos" ON public.todos
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "Allow all for owner" ON public.wallet_transactions;
CREATE POLICY "wallet_transactions_own" ON public.wallet_transactions
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "Allow all for authenticated user" ON public.wechat_messages;
CREATE POLICY "wechat_messages_own" ON public.wechat_messages
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS frontend_read_weekly_digest ON public.weekly_digest;
CREATE POLICY frontend_read_weekly_digest ON public.weekly_digest
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

-- Wallet RPCs historically defaulted p_user_id to a literal owner UUID and
-- were executable by anon/PUBLIC. Keep the old signatures for frontend
-- compatibility but bind authenticated calls to auth.uid(). Service-role
-- callers may still provide an explicit user id for maintenance.
CREATE OR REPLACE FUNCTION public.complete_quest(
  p_quest_id uuid,
  p_note text DEFAULT NULL::text,
  p_user_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_quest RECORD;
  v_user_id uuid := coalesce(auth.uid(), p_user_id);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'authenticated user required' USING ERRCODE = '42501';
  END IF;
  IF auth.uid() IS NOT NULL AND p_user_id IS NOT NULL AND p_user_id <> auth.uid() THEN
    RAISE EXCEPTION 'cannot act for another user' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_quest
  FROM public.quests
  WHERE id = p_quest_id AND user_id = v_user_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', '任务不存在');
  END IF;
  IF v_quest.status = 'completed' THEN
    RETURN jsonb_build_object('success', false, 'error', '任务已完成');
  END IF;

  UPDATE public.quests
  SET status = 'completed', completed_at = now(), completed_note = p_note
  WHERE id = p_quest_id AND user_id = v_user_id;

  IF v_quest.reward_points > 0 THEN
    INSERT INTO public.wallet_transactions (user_id, type, points_delta, coins_delta, description, quest_id)
    VALUES (v_user_id, 'earn', v_quest.reward_points, 0, '完成任务：' || v_quest.title, p_quest_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'quest_title', v_quest.title,
    'points_earned', v_quest.reward_points,
    'completed_at', now()
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.exchange_points_to_coins(
  p_points integer,
  p_user_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_current_points integer;
  v_coins numeric(10,2);
  v_user_id uuid := coalesce(auth.uid(), p_user_id);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'authenticated user required' USING ERRCODE = '42501';
  END IF;
  IF auth.uid() IS NOT NULL AND p_user_id IS NOT NULL AND p_user_id <> auth.uid() THEN
    RAISE EXCEPTION 'cannot act for another user' USING ERRCODE = '42501';
  END IF;
  IF p_points IS NULL OR p_points < 100 THEN
    RETURN jsonb_build_object('success', false, 'error', '最少兑换100积分');
  END IF;

  SELECT COALESCE(SUM(points_delta), 0) INTO v_current_points
  FROM public.wallet_transactions WHERE user_id = v_user_id;

  IF v_current_points < p_points THEN
    RETURN jsonb_build_object('success', false, 'error', '积分不足', 'current_points', v_current_points);
  END IF;

  v_coins := (p_points / 100)::numeric(10,2);
  INSERT INTO public.wallet_transactions (user_id, type, points_delta, coins_delta, description)
  VALUES (v_user_id, 'exchange', -p_points, v_coins, p_points || '积分 → ' || v_coins || '金币');

  RETURN jsonb_build_object(
    'success', true,
    'exchanged_points', p_points,
    'gained_coins', v_coins,
    'remaining_points', v_current_points - p_points
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.spend_coins(
  p_amount numeric,
  p_description text,
  p_user_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_current_coins numeric(10,2);
  v_user_id uuid := coalesce(auth.uid(), p_user_id);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'authenticated user required' USING ERRCODE = '42501';
  END IF;
  IF auth.uid() IS NOT NULL AND p_user_id IS NOT NULL AND p_user_id <> auth.uid() THEN
    RAISE EXCEPTION 'cannot act for another user' USING ERRCODE = '42501';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RETURN jsonb_build_object('success', false, 'error', '金额必须大于0');
  END IF;

  SELECT COALESCE(SUM(coins_delta), 0) INTO v_current_coins
  FROM public.wallet_transactions WHERE user_id = v_user_id;

  IF v_current_coins < p_amount THEN
    RETURN jsonb_build_object('success', false, 'error', '金币不足', 'current_coins', v_current_coins);
  END IF;

  INSERT INTO public.wallet_transactions (user_id, type, points_delta, coins_delta, description)
  VALUES (v_user_id, 'spend', 0, -p_amount, p_description);

  RETURN jsonb_build_object(
    'success', true,
    'spent', p_amount,
    'remaining_coins', v_current_coins - p_amount,
    'description', p_description
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.complete_quest(uuid, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.exchange_points_to_coins(integer, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.spend_coins(numeric, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_quest(uuid, text, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.exchange_points_to_coins(integer, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.spend_coins(numeric, text, uuid) TO authenticated, service_role;
