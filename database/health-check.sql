-- HUNGRY Z health check. It only reads: nothing is changed. Run it in Supabase > SQL Editor.
-- PASS = fine. CHECK = look at the detail; it is not always a fault (for example, a refund waiting for you).
SELECT 'Schedule: ' || j.jobname AS check_name,
       CASE WHEN j.active AND coalesce(r.status, '') = 'succeeded' THEN 'PASS' ELSE 'CHECK' END AS result,
       'last run ' || coalesce(to_char(r.start_time AT TIME ZONE 'Asia/Kolkata', 'DD Mon HH24:MI:SS'), 'none found') || ', ' || coalesce(r.status, 'no status') AS detail
  FROM cron.job j
  LEFT JOIN LATERAL (SELECT d.status, d.start_time FROM cron.job_run_details d WHERE d.jobid = j.jobid AND d.end_time IS NOT NULL ORDER BY d.start_time DESC LIMIT 1) r ON true
 WHERE j.jobname LIKE 'hungry-%'
UNION ALL SELECT 'Manual refund update (SQL 0043)', CASE WHEN count(*) > 0 THEN 'PASS' ELSE 'CHECK' END, count(*) || ' refund function(s) found'
  FROM pg_proc WHERE proname = 'hungry_finish_refund' AND prosrc LIKE '%v_approved%'
UNION ALL SELECT 'Same Razorpay payment saved twice', CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'CHECK' END, count(*) || ' found'
  FROM (SELECT razorpay_payment_id FROM public.payments WHERE razorpay_payment_id IS NOT NULL GROUP BY 1 HAVING count(*) > 1) x
UNION ALL SELECT 'Paid online orders without a captured payment', CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'CHECK' END, count(*) || ' found'
  FROM public.orders o WHERE o.payment_method = 'razorpay' AND o.payment_status = 'paid'
   AND NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.order_id = o.id AND p.status IN ('captured', 'partially_refunded'))
UNION ALL SELECT 'Unpaid online orders older than 5 minutes', CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'CHECK' END, count(*) || ' found'
  FROM public.orders WHERE status = 'pending_payment' AND created_at < now() - interval '5 minutes'
UNION ALL SELECT 'Webhooks received but not finished', CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'CHECK' END, count(*) || ' found'
  FROM public.payment_events WHERE processed_at IS NULL
UNION ALL SELECT 'Refunds waiting for you or Razorpay', CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'CHECK' END, count(*) || ' open'
  FROM public.refunds WHERE status IN ('requested', 'processing', 'failed')
UNION ALL SELECT 'Emails not sent in the last 7 days', CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'CHECK' END, count(*) || ' found'
  FROM public.email_logs WHERE status <> 'sent' AND created_at > now() - interval '7 days'
UNION ALL SELECT 'Devices with push notifications on', CASE WHEN count(*) > 0 THEN 'PASS' ELSE 'CHECK' END, count(*) || ' device(s)'
  FROM public.push_subscriptions
UNION ALL SELECT 'Real-time orders', CASE WHEN count(*) > 0 THEN 'PASS' ELSE 'CHECK' END, count(*) || ' table(s) live: ' || coalesce(string_agg(tablename, ', ' ORDER BY tablename), 'none')
  FROM pg_publication_tables WHERE pubname = 'supabase_realtime'
ORDER BY 2, 1;
