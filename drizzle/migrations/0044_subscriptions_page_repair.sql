-- HUNGRY Z: repairs Admin > Subscriptions and Admin > Accounts.
--   * Puts back the settings row and any missing plan. Existing prices, switches and payments are not changed.
--   * Gives the server access to the five accounting tables again.
--   * Puts back the newest revenue report and subscription refund rule. Running 0040 a second time replaces
--     both with older versions, so do NOT run 0040 again.
--   * Tells Supabase to re-read its list of tables and functions.
-- Deletes nothing, resets nothing and adds no duplicates. Safe to run again. Contains no secrets.
-- Run the whole file in Supabase > SQL Editor. Needs 0040 and 0041, which are already installed.
BEGIN;

-- 1. The settings row and the four plans, only where they are missing
INSERT INTO public.business_settings (id) VALUES (true) ON CONFLICT DO NOTHING;
INSERT INTO public.subscription_plans (id, name, price, days, months, sort) VALUES
  ('weekly', 'Weekly', 39, 7, 0, 1), ('monthly', 'Monthly', 149, 0, 1, 2),
  ('semester', 'Semester', 799, 0, 6, 3), ('yearly', 'Yearly', 1499, 0, 12, 4)
ON CONFLICT (id) DO NOTHING;

-- 2. Only the server reads and writes these. Customers keep reading their own subscriptions.
ALTER TABLE public.business_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operating_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.canteen_settlements ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.business_settings, public.subscription_plans, public.subscriptions, public.operating_expenses, public.canteen_settlements TO service_role;
GRANT ALL ON SEQUENCE public.subscription_invoice_number TO service_role;

-- 3. The revenue report, exactly as in 0041
CREATE OR REPLACE FUNCTION public.hungry_business_report(p_from timestamptz, p_to timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
WITH food AS (
  SELECT coalesce(sum(p.amount_paise), 0)::bigint AS collected, count(*) AS payments,
    coalesce(sum(p.fee_paise), 0)::bigint AS fee_known,
    coalesce(sum(p.amount_paise) FILTER (WHERE p.fee_paise IS NULL), 0)::bigint AS fee_unknown_on
  FROM public.payments p WHERE p.status IN ('captured', 'refunded', 'partially_refunded') AND p.created_at >= p_from AND p.created_at < p_to
), food_back AS (
  SELECT coalesce(sum(r.amount), 0)::bigint * 100 AS amount FROM public.refunds r WHERE r.order_id IS NOT NULL AND r.status = 'processed'
    AND coalesce(r.processed_at, r.updated_at) >= p_from AND coalesce(r.processed_at, r.updated_at) < p_to
), counter AS (
  SELECT coalesce(sum(o.total), 0)::bigint * 100 AS amount FROM public.orders o
  WHERE o.payment_method = 'counter' AND o.payment_status = 'paid' AND o.created_at >= p_from AND o.created_at < p_to
), subs AS (
  SELECT coalesce(sum(s.amount), 0)::bigint * 100 AS collected, count(*) AS payments, coalesce(sum(s.gst_paise), 0)::bigint AS gst,
    coalesce(sum(s.fee_paise), 0)::bigint AS fee_known,
    coalesce(sum(s.amount) FILTER (WHERE s.fee_paise IS NULL), 0)::bigint * 100 AS fee_unknown_on
  FROM public.subscriptions s WHERE s.paid_at >= p_from AND s.paid_at < p_to
), subs_back AS (
  SELECT coalesce(sum(s.amount), 0)::bigint * 100 AS amount, coalesce(sum(s.gst_paise), 0)::bigint AS gst
  FROM public.subscriptions s WHERE s.status = 'refunded' AND s.refunded_at >= p_from AND s.refunded_at < p_to
), spent AS (
  SELECT coalesce(sum(e.amount), 0)::bigint * 100 AS amount FROM public.operating_expenses e
  WHERE e.spent_on >= (p_from AT TIME ZONE 'Asia/Kolkata')::date AND e.spent_on < (p_to AT TIME ZONE 'Asia/Kolkata')::date
), settled AS (
  SELECT coalesce(sum(c.amount), 0)::bigint * 100 AS amount FROM public.canteen_settlements c
  WHERE c.paid_on >= (p_from AT TIME ZONE 'Asia/Kolkata')::date AND c.paid_on < (p_to AT TIME ZONE 'Asia/Kolkata')::date
)
SELECT jsonb_build_object(
  'food', jsonb_build_object('collected', food.collected, 'payments', food.payments, 'refunded', food_back.amount, 'counter', counter.amount, 'settled', settled.amount),
  'subscriptions', jsonb_build_object('collected', subs.collected, 'payments', subs.payments, 'refunded', subs_back.amount, 'gst', subs.gst - subs_back.gst,
    'active', (SELECT count(DISTINCT s.user_id) FROM public.subscriptions s WHERE s.status = 'paid' AND s.starts_at <= now() AND s.ends_at > now()),
    'plans', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.plan_id, 'payments', x.n, 'amount', x.amount) ORDER BY x.amount DESC), '[]'::jsonb)
      FROM (SELECT s.plan_id, count(*) AS n, sum(s.amount)::bigint * 100 AS amount FROM public.subscriptions s WHERE s.paid_at >= p_from AND s.paid_at < p_to GROUP BY 1) x)),
  -- Razorpay tells the server its exact fee. Older payments without one are estimated at 2% + 18% GST.
  'fees', jsonb_build_object('food', food.fee_known + round(food.fee_unknown_on * 0.0236)::bigint, 'subscriptions', subs.fee_known + round(subs.fee_unknown_on * 0.0236)::bigint,
    'estimated', food.fee_unknown_on + subs.fee_unknown_on > 0),
  'expenses', spent.amount,
  -- Every payment since the start, less refunds, money under refund and money already sent. Not limited to the period.
  'canteens', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'collected', c.collected, 'refunded', c.refunded, 'held', c.held, 'settled', c.settled, 'due', c.collected - c.refunded - c.held - c.settled) ORDER BY c.collected - c.refunded - c.held - c.settled DESC), '[]'::jsonb)
    FROM (SELECT k.id, k.name,
      coalesce((SELECT sum(p.amount_paise) FROM public.payments p JOIN public.orders o ON o.id = p.order_id WHERE o.canteen_id = k.id AND p.status IN ('captured', 'refunded', 'partially_refunded')), 0)::bigint AS collected,
      coalesce((SELECT sum(r.amount) FROM public.refunds r JOIN public.orders o ON o.id = r.order_id WHERE o.canteen_id = k.id AND r.status = 'processed'), 0)::bigint * 100 AS refunded,
      -- The newest refund of each order decides: requested, approved or failed money may still go back to the customer.
      coalesce((SELECT sum(x.amount) FROM (SELECT DISTINCT ON (r.order_id) r.amount, r.status FROM public.refunds r JOIN public.orders o ON o.id = r.order_id
        WHERE o.canteen_id = k.id ORDER BY r.order_id, r.created_at DESC, r.id DESC) x WHERE x.status IN ('requested', 'processing', 'failed')), 0)::bigint * 100 AS held,
      coalesce((SELECT sum(t.amount) FROM public.canteen_settlements t WHERE t.canteen_id = k.id), 0)::bigint * 100 AS settled
      FROM public.canteens k) c WHERE c.collected > 0 OR c.settled > 0))
FROM food, food_back, counter, subs, subs_back, spent, settled;
$$;

-- 4. The subscription refund rule, exactly as in 0041
CREATE OR REPLACE FUNCTION public.hungry_refund_subscription(p_subscription uuid, p_state text, p_refund_id text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v public.subscriptions%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.subscriptions WHERE id = p_subscription FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_state = 'refund_pending' THEN
    IF v.status <> 'paid' THEN RETURN false; END IF;
    IF EXISTS (SELECT 1 FROM public.subscriptions s WHERE s.user_id = v.user_id AND s.status = 'paid' AND s.starts_at > v.starts_at) THEN
      RAISE EXCEPTION 'HUNGRY:refund_latest_first';
    END IF;
    UPDATE public.subscriptions SET status = 'refund_pending' WHERE id = v.id;
  ELSIF p_state = 'refunded' THEN
    IF v.status NOT IN ('paid', 'refund_pending') THEN RETURN false; END IF;
    UPDATE public.subscriptions SET status = 'refunded', refunded_at = now(), razorpay_refund_id = coalesce(p_refund_id, razorpay_refund_id) WHERE id = v.id;
  ELSIF p_state = 'paid' THEN
    -- Razorpay refused the refund: the subscription continues.
    IF v.status <> 'refund_pending' THEN RETURN false; END IF;
    UPDATE public.subscriptions SET status = 'paid' WHERE id = v.id;
  ELSE RAISE EXCEPTION 'HUNGRY:invalid_refund_state';
  END IF;
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.hungry_business_report(timestamptz, timestamptz), public.hungry_refund_subscription(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hungry_business_report(timestamptz, timestamptz), public.hungry_refund_subscription(uuid, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Result: every line should say READY. It shows no secrets.
SELECT 'Settings' AS part, CASE WHEN count(*) = 1 THEN 'READY: a subscription is ' || CASE WHEN bool_or(subscription_required) THEN 'needed' ELSE 'not needed' END || ' to order' ELSE 'MISSING: run this file again' END AS result FROM public.business_settings
UNION ALL
SELECT 'Plans', CASE WHEN count(*) = 4 THEN 'READY: ' || string_agg(name || ' ' || price || CASE WHEN active THEN '' ELSE ' (off)' END, ', ' ORDER BY sort) ELSE 'MISSING: run this file again' END FROM public.subscription_plans
UNION ALL
SELECT 'Server access', CASE WHEN bool_and(has_table_privilege('service_role', 'public.' || t, 'SELECT') AND has_table_privilege('service_role', 'public.' || t, 'UPDATE'))
    AND has_function_privilege('service_role', 'public.hungry_business_report(timestamptz,timestamptz)', 'EXECUTE') THEN 'READY' ELSE 'BLOCKED: run this file again' END
  FROM unnest(ARRAY['business_settings', 'subscription_plans', 'subscriptions', 'operating_expenses', 'canteen_settlements']) t
UNION ALL
SELECT 'Order rule', CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'hz_require_subscription' AND tgenabled <> 'D') THEN 'READY' ELSE 'MISSING' END
UNION ALL
SELECT 'Subscriptions', 'READY: ' || count(*) FILTER (WHERE status = 'paid' AND ends_at > now()) || ' active or upcoming, ' || count(*) FILTER (WHERE status = 'paid' AND ends_at <= now()) || ' ended, '
  || count(*) FILTER (WHERE status = 'refund_pending') || ' refunding, ' || count(*) FILTER (WHERE status = 'refunded') || ' refunded' FROM public.subscriptions
UNION ALL
SELECT 'Revenue report', CASE WHEN r ? 'subscriptions' AND r ? 'canteens' THEN 'READY: ' || ((r -> 'subscriptions' ->> 'payments') || ' subscription payments since the start') ELSE 'BROKEN' END
  FROM (SELECT public.hungry_business_report('2025-01-01', now() + interval '1 day') AS r) x;
