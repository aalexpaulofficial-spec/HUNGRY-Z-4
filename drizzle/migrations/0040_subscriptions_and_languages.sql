-- HUNGRY Z subscriptions for students, faculty and guests, plus Tamil and Malayalam for the Canteen Dashboard.
--   * Plans with prices that admins can change. A payment always keeps the price it was made at.
--   * One row per payment: it is the subscription period, the invoice and the payment history.
--   * A database rule refuses new orders without a subscription, online or at the counter. Orders that
--     already exist are never touched.
--   * THE RULE STARTS SWITCHED OFF. After deploying the new version, switch it on in Admin > Subscriptions.
--     Switching it on earlier would stop every order, because the old version cannot sell subscriptions.
--   * Separate accounts for canteen settlements, subscriptions, Razorpay fees, expenses and team profit.
-- Safe to run again. Contains no secrets. Run it in Supabase > SQL Editor AFTER 0039 and BEFORE deploying.
BEGIN;

-- 1. Dashboard languages
DO $$
DECLARE c text;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.user_language_preferences'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%language%' LOOP
    EXECUTE format('ALTER TABLE public.user_language_preferences DROP CONSTRAINT %I', c);
  END LOOP;
  ALTER TABLE public.user_language_preferences ADD CONSTRAINT user_language_preferences_language_check CHECK (language IN ('en', 'hi', 'kn', 'ta', 'ml'));
END $$;

-- 2. Notification types
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_notification_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_notification_type_check CHECK (notification_type IN (
  'order_accepted', 'order_preparing', 'order_ready', 'order_reminder', 'order_collected', 'order_uncollected',
  'order_cancelled', 'refund_update', 'new_online_order', 'faculty_event_request', 'faculty_event_update',
  'faculty_event_published', 'canteen_registration', 'subscription_update', 'subscription_reminder'
));

-- 3. Settings: one row
CREATE TABLE IF NOT EXISTS public.business_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  subscription_required boolean NOT NULL DEFAULT false,
  gst_registered boolean NOT NULL DEFAULT false,
  gst_rate numeric(5,2) NOT NULL DEFAULT 18 CHECK (gst_rate BETWEEN 0 AND 40),
  gstin text NOT NULL DEFAULT '' CHECK (gstin = '' OR gstin ~ '^[0-9]{2}[A-Z0-9]{13}$'),
  seller_name text NOT NULL DEFAULT 'HUNGRY Z — A FLAMESONE Product' CHECK (char_length(seller_name) BETWEEN 1 AND 120),
  seller_address text NOT NULL DEFAULT '' CHECK (char_length(seller_address) <= 300),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT gst_registered OR gstin <> '')
);
INSERT INTO public.business_settings (id) VALUES (true) ON CONFLICT DO NOTHING;

-- 4. Plans
CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id text PRIMARY KEY CHECK (id IN ('weekly', 'monthly', 'semester', 'yearly')),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  price integer NOT NULL CHECK (price BETWEEN 1 AND 100000),
  days integer NOT NULL DEFAULT 0 CHECK (days >= 0),
  months integer NOT NULL DEFAULT 0 CHECK (months >= 0),
  active boolean NOT NULL DEFAULT true,
  sort integer NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (days + months > 0)
);
INSERT INTO public.subscription_plans (id, name, price, days, months, sort) VALUES
  ('weekly', 'Weekly', 39, 7, 0, 1), ('monthly', 'Monthly', 149, 0, 1, 2),
  ('semester', 'Semester', 799, 0, 6, 3), ('yearly', 'Yearly', 1499, 0, 12, 4)
ON CONFLICT (id) DO NOTHING;

-- 5. Subscription payments. Amounts in rupees unless the column says paise.
CREATE SEQUENCE IF NOT EXISTS public.subscription_invoice_number;
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  customer_role text NOT NULL,
  plan_id text NOT NULL REFERENCES public.subscription_plans(id),
  plan_name text NOT NULL,
  amount integer NOT NULL CHECK (amount > 0),
  period interval NOT NULL,
  status text NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'paid', 'refund_pending', 'refunded')),
  razorpay_order_id text UNIQUE,
  razorpay_payment_id text UNIQUE,
  payment_method text,
  failure_reason text,
  invoice_number text UNIQUE,
  gst_rate numeric(5,2) NOT NULL DEFAULT 0,
  gst_paise integer NOT NULL DEFAULT 0,
  fee_paise integer,
  fee_tax_paise integer,
  razorpay_refund_id text UNIQUE,
  refunded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  starts_at timestamptz,
  ends_at timestamptz,
  CHECK (status = 'created' OR (paid_at IS NOT NULL AND starts_at IS NOT NULL AND ends_at > starts_at AND invoice_number IS NOT NULL AND razorpay_payment_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS subscriptions_active ON public.subscriptions (user_id, ends_at DESC) WHERE status = 'paid';
CREATE INDEX IF NOT EXISTS subscriptions_user ON public.subscriptions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS subscriptions_ending ON public.subscriptions (ends_at) WHERE status = 'paid';

-- 6. Accounting entries made by admins
CREATE TABLE IF NOT EXISTS public.operating_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL CHECK (category IN ('hosting', 'messaging', 'marketing', 'salaries', 'legal', 'taxes', 'other')),
  amount integer NOT NULL CHECK (amount BETWEEN 1 AND 100000000),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 200),
  spent_on date NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.canteen_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  canteen_id uuid NOT NULL REFERENCES public.canteens(id) ON DELETE RESTRICT,
  amount integer NOT NULL CHECK (amount BETWEEN 1 AND 100000000),
  bank_reference text NOT NULL CHECK (char_length(bank_reference) BETWEEN 4 AND 60),
  paid_on date NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (canteen_id, bank_reference)
);
CREATE INDEX IF NOT EXISTS canteen_settlements_canteen ON public.canteen_settlements (canteen_id, paid_on DESC);
-- What Razorpay really charged for each food payment. Both are included in fee_paise.
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS fee_paise integer;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS fee_tax_paise integer;

-- 7. Who may read what. Every write goes through the server.
ALTER TABLE public.business_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operating_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.canteen_settlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.business_settings, public.subscription_plans, public.subscriptions, public.operating_expenses, public.canteen_settlements FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.subscription_invoice_number FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.business_settings, public.subscription_plans, public.subscriptions, public.operating_expenses, public.canteen_settlements TO service_role;
GRANT ALL ON SEQUENCE public.subscription_invoice_number TO service_role;
GRANT SELECT ON public.subscriptions TO authenticated;
DROP POLICY IF EXISTS "Own subscriptions" ON public.subscriptions;
CREATE POLICY "Own subscriptions" ON public.subscriptions FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- 8. The rule
CREATE OR REPLACE FUNCTION public.hungry_subscribed_until(p_user uuid)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  -- Renewals follow on from each other, so the last one that has already started or follows a running one counts.
  SELECT max(s.ends_at) FROM public.subscriptions s
   WHERE s.user_id = p_user AND s.status = 'paid' AND s.ends_at > now()
     AND EXISTS (SELECT 1 FROM public.subscriptions n WHERE n.user_id = p_user AND n.status = 'paid' AND n.starts_at <= now() AND n.ends_at > now());
$$;

CREATE OR REPLACE FUNCTION public.hz_require_subscription() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF (SELECT subscription_required FROM public.business_settings) AND public.hungry_subscribed_until(NEW.user_id) IS NULL THEN
    RAISE EXCEPTION 'HUNGRY:subscription_required';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_require_subscription ON public.orders;
CREATE TRIGGER hz_require_subscription BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION public.hz_require_subscription();

-- 9. Buying a plan
CREATE OR REPLACE FUNCTION public.hungry_start_subscription(p_user uuid, p_plan text, p_price integer)
RETURNS SETOF public.subscriptions LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_plan public.subscription_plans%ROWTYPE; v_role text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('hungry-subscription:' || p_user, 0));
  SELECT role INTO v_role FROM public.profiles WHERE id = p_user;
  IF v_role IS NULL OR v_role NOT IN ('student', 'faculty', 'guest') THEN RAISE EXCEPTION 'HUNGRY:not_a_customer'; END IF;
  SELECT * INTO v_plan FROM public.subscription_plans WHERE id = p_plan AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'HUNGRY:plan_unavailable'; END IF;
  IF v_plan.price IS DISTINCT FROM p_price THEN RAISE EXCEPTION 'HUNGRY:plan_price_changed'; END IF;
  -- An unfinished checkout for the same plan and price is continued instead of starting a second one.
  RETURN QUERY SELECT * FROM public.subscriptions s
    WHERE s.user_id = p_user AND s.plan_id = p_plan AND s.amount = v_plan.price AND s.status = 'created' AND s.created_at > now() - interval '1 day'
    ORDER BY s.created_at DESC LIMIT 1;
  IF FOUND THEN RETURN; END IF;
  RETURN QUERY INSERT INTO public.subscriptions (user_id, customer_role, plan_id, plan_name, amount, period)
    VALUES (p_user, v_role, v_plan.id, v_plan.name, v_plan.price, make_interval(months => v_plan.months, days => v_plan.days)) RETURNING *;
END $$;

-- Called only after the server has confirmed the payment with Razorpay. Safe to call again.
CREATE OR REPLACE FUNCTION public.hungry_confirm_subscription(
  p_subscription uuid, p_payment_id text, p_method text, p_fee_paise integer, p_fee_tax_paise integer
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v public.subscriptions%ROWTYPE; v_set public.business_settings%ROWTYPE; v_from timestamptz; v_renewal boolean;
BEGIN
  SELECT * INTO v FROM public.subscriptions WHERE id = p_subscription;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  -- One payment at a time per customer, so two renewals can never cover the same days.
  PERFORM pg_advisory_xact_lock(hashtextextended('hungry-subscription:' || coalesce(v.user_id, v.id), 0));
  SELECT * INTO v FROM public.subscriptions WHERE id = p_subscription FOR UPDATE;
  IF v.status <> 'created' THEN
    UPDATE public.subscriptions SET fee_paise = coalesce(p_fee_paise, fee_paise), fee_tax_paise = coalesce(p_fee_tax_paise, fee_tax_paise)
     WHERE id = v.id AND razorpay_payment_id = p_payment_id;
    RETURN CASE WHEN v.razorpay_payment_id <> p_payment_id THEN 'duplicate_payment' WHEN v.status = 'paid' THEN 'already_paid' ELSE v.status END;
  END IF;
  SELECT * INTO v_set FROM public.business_settings;
  SELECT max(ends_at) INTO v_from FROM public.subscriptions WHERE user_id = v.user_id AND status = 'paid' AND ends_at > now();
  v_renewal := EXISTS (SELECT 1 FROM public.subscriptions WHERE user_id = v.user_id AND status = 'paid');
  v_from := coalesce(v_from, now());
  UPDATE public.subscriptions SET
    status = 'paid', paid_at = now(), starts_at = v_from, ends_at = v_from + period, failure_reason = NULL,
    razorpay_payment_id = p_payment_id, payment_method = p_method, fee_paise = p_fee_paise, fee_tax_paise = p_fee_tax_paise,
    invoice_number = 'HZS' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-' || lpad(nextval('public.subscription_invoice_number')::text, 6, '0'),
    gst_rate = CASE WHEN v_set.gst_registered THEN v_set.gst_rate ELSE 0 END,
    gst_paise = CASE WHEN v_set.gst_registered THEN round(amount * 100 * v_set.gst_rate / (100 + v_set.gst_rate)) ELSE 0 END
  WHERE id = v.id RETURNING * INTO v;
  IF v.user_id IS NOT NULL THEN PERFORM public.hz_create_notification(v.user_id, 'subscription_update',
    CASE WHEN v_renewal THEN 'Subscription renewed' ELSE 'Subscription active' END,
    format('Your %s plan is paid. You can order until %s.', v.plan_name, to_char(v.ends_at AT TIME ZONE 'Asia/Kolkata', 'FMDD Mon YYYY')),
    '/app?subscription=1', 'subscription:' || v.id || ':paid'); END IF;
  PERFORM public.hz_log_activity('payments', 'info', CASE WHEN v_renewal THEN 'Subscription renewed' ELSE 'New subscription' END,
    format('%s · ₹%s · %s', v.plan_name, v.amount, v.invoice_number), 'subscription:' || v.id || ':paid', v.user_id);
  RETURN 'paid';
END $$;

-- Refunds an admin starts, and Razorpay's answer to them. Only the last period can be refunded, so no gap
-- appears between two paid periods.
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
    IF v.user_id IS NOT NULL THEN PERFORM public.hz_create_notification(v.user_id, 'subscription_update', 'Subscription refunded',
      format('₹%s for your %s plan has been refunded. Banks usually take 5–7 business working days.', v.amount, v.plan_name),
      '/app?subscription=1', 'subscription:' || v.id || ':refunded'); END IF;
    PERFORM public.hz_log_activity('refunds', 'info', 'Subscription refunded', format('%s · ₹%s · %s', v.plan_name, v.amount, v.invoice_number), 'subscription:' || v.id || ':refunded', v.user_id);
  ELSIF p_state = 'paid' THEN
    -- Razorpay refused the refund: the subscription continues.
    IF v.status <> 'refund_pending' THEN RETURN false; END IF;
    UPDATE public.subscriptions SET status = 'paid' WHERE id = v.id;
  ELSE RAISE EXCEPTION 'HUNGRY:invalid_refund_state';
  END IF;
  RETURN true;
END $$;

-- 10. Reminders: three days and one day before the end (weekly plans: one day), and when it has ended.
CREATE OR REPLACE FUNCTION public.hungry_send_subscription_reminders()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN
    SELECT s.id, s.user_id, s.plan_name, s.ends_at,
      CASE WHEN s.ends_at <= now() THEN 'ended' WHEN s.ends_at <= now() + interval '1 day' THEN '1d' ELSE '3d' END AS stage
    FROM public.subscriptions s
    WHERE s.status = 'paid' AND s.user_id IS NOT NULL
      AND s.ends_at BETWEEN now() - interval '1 day' AND now() + CASE WHEN s.period <= interval '7 days' THEN interval '1 day' ELSE interval '3 days' END
      AND NOT EXISTS (SELECT 1 FROM public.subscriptions later WHERE later.user_id = s.user_id AND later.status = 'paid' AND later.ends_at > s.ends_at)
  LOOP
    IF public.hz_create_notification(r.user_id, 'subscription_reminder',
      CASE r.stage WHEN 'ended' THEN 'Subscription ended' WHEN '1d' THEN 'Subscription ends soon' ELSE 'Subscription ends in 3 days' END,
      CASE r.stage WHEN 'ended' THEN format('Your %s plan has ended. Renew it to place new orders. Orders you have already placed are not affected.', r.plan_name)
        ELSE format('Your %s plan ends on %s. Renew now and the new period starts when this one ends.', r.plan_name, to_char(r.ends_at AT TIME ZONE 'Asia/Kolkata', 'FMDD Mon, FMHH12:MI am')) END,
      '/app?subscription=1', 'subscription:' || r.id || ':' || r.stage) IS NOT NULL THEN n := n + 1; END IF;
  END LOOP;
  RETURN n;
END $$;
SELECT cron.schedule('hungry-subscription-reminders', '*/10 * * * *', 'SELECT public.hungry_send_subscription_reminders();');

-- 11. The accounts for a period, in paise. Canteen money is never counted as HUNGRY Z income.
CREATE OR REPLACE FUNCTION public.hungry_business_report(p_from timestamptz, p_to timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
WITH food AS (
  SELECT coalesce(sum(p.amount_paise), 0)::bigint AS collected, count(*) AS payments,
    coalesce(sum(p.fee_paise), 0)::bigint AS fee_known,
    coalesce(sum(p.amount_paise) FILTER (WHERE p.fee_paise IS NULL), 0)::bigint AS fee_unknown_on
  FROM public.payments p WHERE p.status IN ('captured', 'refunded', 'partially_refunded') AND p.created_at >= p_from AND p.created_at < p_to
), food_back AS (
  SELECT coalesce(sum(r.amount), 0)::bigint * 100 AS amount FROM public.refunds r WHERE r.status = 'processed' AND r.updated_at >= p_from AND r.updated_at < p_to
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
  -- Every payment since the start, less refunds and money already sent. Not limited to the period.
  'canteens', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'collected', c.collected, 'refunded', c.refunded, 'settled', c.settled, 'due', c.collected - c.refunded - c.settled) ORDER BY c.collected - c.refunded - c.settled DESC), '[]'::jsonb)
    FROM (SELECT k.id, k.name,
      coalesce((SELECT sum(p.amount_paise) FROM public.payments p JOIN public.orders o ON o.id = p.order_id WHERE o.canteen_id = k.id AND p.status IN ('captured', 'refunded', 'partially_refunded')), 0)::bigint AS collected,
      coalesce((SELECT sum(r.amount) FROM public.refunds r JOIN public.orders o ON o.id = r.order_id WHERE o.canteen_id = k.id AND r.status = 'processed'), 0)::bigint * 100 AS refunded,
      coalesce((SELECT sum(t.amount) FROM public.canteen_settlements t WHERE t.canteen_id = k.id), 0)::bigint * 100 AS settled
      FROM public.canteens k) c WHERE c.collected > 0 OR c.settled > 0))
FROM food, food_back, counter, subs, subs_back, spent, settled;
$$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['hungry_subscribed_until(uuid)', 'hz_require_subscription()', 'hungry_start_subscription(uuid,text,integer)',
    'hungry_confirm_subscription(uuid,text,text,integer,integer)', 'hungry_refund_subscription(uuid,text,text)',
    'hungry_send_subscription_reminders()', 'hungry_business_report(timestamptz,timestamptz)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'subscriptions') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.subscriptions;
  END IF;
END $$;

COMMIT;

-- Result: every line should say READY. It shows no secrets.
SELECT 'Subscription plans' AS part, CASE WHEN count(*) = 4 THEN 'READY: ' || string_agg(name || ' ₹' || price, ', ' ORDER BY sort) ELSE 'MISSING: run this file again' END AS result FROM public.subscription_plans
UNION ALL
SELECT 'Order rule', CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'hz_require_subscription') THEN 'READY: ' || (SELECT CASE WHEN subscription_required THEN 'switched ON' ELSE 'switched off until you turn it on in Admin' END FROM public.business_settings) ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Expiry reminders', CASE WHEN EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'hungry-subscription-reminders') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Tamil and Malayalam', CASE WHEN EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_language_preferences_language_check' AND pg_get_constraintdef(oid) LIKE '%ml%') THEN 'READY' ELSE 'MISSING: run this file again' END;
