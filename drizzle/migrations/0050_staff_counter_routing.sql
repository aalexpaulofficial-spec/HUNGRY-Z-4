-- HUNGRY Z 0050: every order reaches the right counter, and the staff of that counter see it.
--   * An order goes to the counter that serves most of its food. Before, a mixed order went to an arbitrary one.
--   * "Counter 3", "counter3" and "3" are the same counter, so a different way of typing it never hides an order.
--   * Staff still see only paid orders of their own canteen and counter. Nothing else changes for them.
-- Safe to run again. Existing orders, dishes, staff and payments are not changed.
BEGIN;

-- 1. One way to compare counter names. An empty name is Counter 1, as shown in the app.
CREATE OR REPLACE FUNCTION public.hz_counter_key(p_counter text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN k = '' THEN 'counter1' WHEN k ~ '^(counter)?[0-9]+$' THEN 'counter' || coalesce(nullif(ltrim(regexp_replace(k, '^counter', ''), '0'), ''), '0') ELSE k END
    FROM (SELECT regexp_replace(lower(coalesce(p_counter, '')), '[[:space:]._#-]+', '', 'g') AS k) t
$$;

-- 2. A new order's counter, from the dishes in it. An equal split goes to the first counter by name, so it is always the same one.
CREATE OR REPLACE FUNCTION public.hz_route_order_counter()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_counter text;
BEGIN
  IF jsonb_typeof(NEW.lines) IS DISTINCT FROM 'array' THEN RETURN NEW; END IF;
  SELECT coalesce(nullif(btrim(min(m.counter)), ''), 'Counter 1') INTO v_counter
    FROM jsonb_array_elements(NEW.lines) l
    JOIN public.menu_items m ON m.id::text = l.value ->> 'id' AND m.canteen_id = NEW.canteen_id
   GROUP BY public.hz_counter_key(m.counter)
   ORDER BY sum(CASE WHEN l.value ->> 'qty' ~ '^[0-9]{1,4}$' THEN (l.value ->> 'qty')::integer ELSE 1 END) DESC, public.hz_counter_key(m.counter)
   LIMIT 1;
  IF v_counter IS NOT NULL THEN NEW.counter := v_counter; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hz_route_order_counter ON public.orders;
CREATE TRIGGER hz_route_order_counter BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION public.hz_route_order_counter();

-- 3. What staff see: paid orders of their own canteen and counter from the last 7 days.
CREATE OR REPLACE FUNCTION public.hz_staff_counter()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.hz_counter_key(s.counter) FROM public.hz_working_staff(auth.uid(), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id') s WHERE NOT s.must_change_code
$$;
DROP POLICY IF EXISTS "Staff read their counter orders" ON public.orders;
CREATE POLICY "Staff read their counter orders" ON public.orders FOR SELECT TO authenticated USING (
  canteen_id = (SELECT public.hz_staff_canteen())
  AND public.hz_counter_key(counter) = (SELECT public.hz_staff_counter())
  AND status <> 'pending_payment'
  AND payment_status IN ('paid', 'refund_pending', 'refunded')
  AND created_at > now() - interval '7 days'
);

-- 4. Mark Collected, with the same comparison. All its other checks are unchanged.
CREATE OR REPLACE FUNCTION public.hungry_staff_collect_order(p_user uuid, p_session text, p_order uuid, p_pickup_code text, p_payment_taken boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v public.canteen_staff%ROWTYPE; o public.orders%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.hz_working_staff(p_user, p_session);
  IF NOT FOUND OR v.must_change_code THEN RAISE EXCEPTION 'STAFF:not_active'; END IF;
  -- Waits for a deactivation or counter change that is being saved right now, then uses its result.
  SELECT * INTO v FROM public.canteen_staff WHERE id = v.id AND status = 'active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'STAFF:not_active'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND OR o.canteen_id <> v.canteen_id OR public.hz_counter_key(o.counter) <> public.hz_counter_key(v.counter) THEN RAISE EXCEPTION 'STAFF:not_your_counter'; END IF;
  IF o.status = 'collected' OR (o.completion_workflow = 'printed' AND o.food_received_confirmed_at IS NOT NULL) THEN RAISE EXCEPTION 'STAFF:already_collected'; END IF;
  IF o.status NOT IN ('placed', 'preparing', 'ready') THEN RAISE EXCEPTION 'STAFF:order_closed'; END IF;
  IF o.pickup_code IS DISTINCT FROM btrim(coalesce(p_pickup_code, '')) THEN RAISE EXCEPTION 'STAFF:wrong_code'; END IF;
  -- Only the canteen owner confirms counter payments. p_payment_taken is no longer used.
  IF o.payment_status IN ('refund_pending', 'refunded') THEN RAISE EXCEPTION 'STAFF:order_closed'; END IF;
  IF o.payment_status <> 'paid' THEN RAISE EXCEPTION 'STAFF:payment_needed'; END IF;
  UPDATE public.orders SET status = 'collected', completion_workflow = 'manual'
   WHERE id = o.id;
  INSERT INTO public.canteen_order_collections (order_id, canteen_id, staff_id, staff_code, staff_name, counter, order_number, payment_taken)
    VALUES (o.id, o.canteen_id, v.id, v.staff_code, v.full_name, o.counter, o.order_number, false);
  INSERT INTO public.canteen_staff_activity (canteen_id, staff_id, action, detail) VALUES (v.canteen_id, v.id, 'order_collected', o.order_number);
END $$;

REVOKE ALL ON FUNCTION public.hz_counter_key(text), public.hz_route_order_counter(), public.hz_staff_counter(), public.hungry_staff_collect_order(uuid,text,uuid,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hz_counter_key(text), public.hz_route_order_counter(), public.hz_staff_counter(), public.hungry_staff_collect_order(uuid,text,uuid,text,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.hz_counter_key(text), public.hz_staff_counter() TO authenticated;

-- 5. Orders must be sent out live. This is normally already the case.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'orders') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
  END IF;
END $$;

COMMIT;

-- Result: the first three lines should say READY. Then one line per counter on the menu of each approved canteen.
SELECT 'Order routing' AS part, CASE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'hz_route_order_counter') THEN 'READY' ELSE 'MISSING: run this file again' END AS result
UNION ALL
SELECT 'Staff order rule', CASE WHEN EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'orders' AND policyname = 'Staff read their counter orders' AND qual LIKE '%hz_counter_key%') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Live updates', CASE WHEN EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'orders') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT c.name || ' · ' || coalesce(nullif(btrim(min(m.counter)), ''), 'Counter 1'),
       CASE WHEN s.n > 0 THEN s.n || ' active staff' ELSE 'NO STAFF: assign someone in Staff Management' END
  FROM public.canteens c JOIN public.menu_items m ON m.canteen_id = c.id
  CROSS JOIN LATERAL (SELECT count(*) AS n FROM public.canteen_staff w WHERE w.canteen_id = c.id AND w.status = 'active' AND public.hz_counter_key(w.counter) = public.hz_counter_key(m.counter)) s
 WHERE c.is_active
 GROUP BY c.id, c.name, public.hz_counter_key(m.counter), s.n;
