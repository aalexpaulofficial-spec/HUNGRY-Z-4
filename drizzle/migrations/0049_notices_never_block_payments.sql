-- HUNGRY Z 0049: a notice can never block a payment, an order or a subscription.
--
-- Before this, marking an order paid and telling the canteen about it were one step. If the canteen's owner account
-- no longer existed, the notice was refused and the payment update was undone with it, so Razorpay's
-- payment.captured, payment.authorized and order.paid webhooks failed again and again.
--
-- Safe to run again. No order, payment, canteen or account is deleted.
BEGIN;

-- 1. A notice that cannot be delivered is written to Admin > Activity instead of undoing the work it is about.
CREATE OR REPLACE FUNCTION public.hz_create_notification(
  p_user_id uuid, p_type text, p_title text, p_body text, p_href text, p_dedupe_key text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  IF p_user_id IS NULL THEN RETURN NULL; END IF;
  BEGIN
    INSERT INTO public.notifications(recipient_user_id, notification_type, title, body, href, dedupe_key)
    VALUES (p_user_id, p_type, left(p_title,120), left(p_body,500), p_href, left(p_dedupe_key,240))
    ON CONFLICT (dedupe_key) DO NOTHING
    RETURNING id INTO v_id;
  EXCEPTION WHEN OTHERS THEN
    v_id := NULL;
    PERFORM public.hz_log_activity('system', 'attention', 'A notice could not be delivered',
      format('"%s" (%s) for account %s: %s', left(p_title, 80), p_type, p_user_id, left(SQLERRM, 200)),
      'notice-not-delivered:' || p_user_id || ':' || current_date);
  END;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.hz_create_notification(uuid,text,text,text,text,text) FROM PUBLIC, anon, authenticated;

-- 2. The same for the push message sent after a notice: if it cannot be queued, the notice in the app is kept.
CREATE OR REPLACE FUNCTION public.hz_queue_web_push()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_url text; v_apikey text;
BEGIN
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'notification_dispatch_url' LIMIT 1;
  SELECT decrypted_secret INTO v_apikey FROM vault.decrypted_secrets WHERE name = 'notification_dispatch_apikey' LIMIT 1;
  IF v_url IS NULL OR v_apikey IS NULL THEN
    RAISE WARNING 'Web Push dispatch is not configured; notification % remains available in-app', NEW.id;
    RETURN NEW;
  END IF;
  PERFORM net.http_post(
    url := rtrim(v_url, '/') || '/functions/v1/dispatch-push',
    body := jsonb_build_object('notification_id', NEW.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', v_apikey),
    timeout_milliseconds := 5000
  );
  RETURN NEW;
EXCEPTION WHEN undefined_table OR undefined_function OR invalid_schema_name THEN
  RAISE WARNING 'Web Push dispatch requires Supabase Vault and pg_net';
  RETURN NEW;
WHEN OTHERS THEN
  PERFORM public.hz_log_activity('system', 'attention', 'A push message could not be sent',
    format('The notice is still shown in the app. %s', left(SQLERRM, 200)), 'push-not-queued:' || current_date);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.hz_queue_web_push() FROM PUBLIC, anon, authenticated;

-- 3. Canteens linked to an owner account that no longer exists. The link is cleared and written to Admin > Activity.
--    The owner signs in with the same Canteen Owner ID and Password Code and is linked again.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    UPDATE public.canteens SET owner_user_id = NULL
     WHERE owner_user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = canteens.owner_user_id)
    RETURNING id, name
  LOOP
    PERFORM public.hz_log_activity('canteens', 'attention', 'A canteen owner must sign in again',
      format('%s was linked to an account that no longer exists. Its owner gets no notices until they sign in once.', c.name),
      'owner-account-missing:' || c.id);
  END LOOP;
END $$;

-- 4. From now on the database clears the link by itself if an owner account is deleted.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'canteens_owner_user_id_fkey' AND conrelid = 'public.canteens'::regclass) THEN
    ALTER TABLE public.canteens ADD CONSTRAINT canteens_owner_user_id_fkey
      FOREIGN KEY (owner_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
  END IF;
END $$;

COMMIT;

-- Result: the first two lines should say READY. A line for a canteen means its owner should sign in once.
SELECT 'Payments no longer depend on notices' AS part,
       CASE WHEN pg_get_functiondef('public.hz_create_notification(uuid,text,text,text,text,text)'::regprocedure) LIKE '%notice-not-delivered%' THEN 'READY' ELSE 'MISSING: run this file again' END AS result
UNION ALL
SELECT 'Owner links stay correct',
       CASE WHEN EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'canteens_owner_user_id_fkey') THEN 'READY' ELSE 'MISSING: run this file again' END
UNION ALL
SELECT 'Canteen: ' || name, 'The owner should sign in once to get notices'
  FROM public.canteens WHERE is_active AND owner_user_id IS NULL;
