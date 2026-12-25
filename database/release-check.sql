-- HUNGRY Z Version 1.0: is the live database the same as the code? It only reads: nothing is changed. It shows no customer data and no secrets.
-- Run it in Supabase > SQL Editor. Every line should say READY. CHECK names what is missing or different.
WITH want_functions AS (SELECT split_part(x, ':', 1) AS name, split_part(x, ':', 2) AS code FROM unnest(string_to_array(regexp_replace(btrim($list$
  apps_guard_update:c88d8d canteens_guard_update:c88d8d current_canteen:30d7b6 guard_order_canteen_availability:13a22f handle_new_user:6172da
  has_role:379801 hungry_acknowledge_bill_print_thank_you:8eab07 hungry_acknowledge_collected_order_thank_you:f475a5 hungry_admin_events:4c7684
  hungry_admin_faculty:9f96b5 hungry_admin_today:783144 hungry_allow_canteen_owner_login:e55dc5 hungry_allow_staff_login:5d6f5a
  hungry_approve_refund:161305 hungry_ask_faculty_approval:83715c hungry_audit_faculty_event_capacity_change:73f191
  hungry_audit_faculty_event_change:623d8a hungry_audit_faculty_event_token_change:4a0143 hungry_business_report:428e5c
  hungry_cancel_counter_order:44c000 hungry_cancel_faculty_event_token:f72db6 hungry_cancel_overdue_counter_orders:0c017e
  hungry_cancel_unpaid_order:45c866 hungry_cannot_make_order:38c05d hungry_canteen_code_not_owner_id:710dee hungry_change_staff_code:090492
  hungry_check_event_code:a0e7cb hungry_checkout_order:276ae1 hungry_claim_admin_mail:d2fa39 hungry_claim_map_slot:b45e9e
  hungry_claim_unpaid_orders:81796a hungry_close_late_orders:245d53 hungry_collect_faculty_event_token:4df1de hungry_complete_faculty_event:1d9ed2
  hungry_complete_scanner_usage:dc03cb hungry_confirm_counter_payment:ceacb9 hungry_confirm_order_bill_print:390721
  hungry_confirm_printed_order_food_received:415871 hungry_confirm_subscription:75ccde hungry_create_staff:391989 hungry_decide_faculty:fa5cab
  hungry_delay_order:50559e hungry_distribute_faculty_event_tokens:fe4c8f hungry_end_staff_session:cd2c04 hungry_end_uncollected_orders:cd528a
  hungry_expire_stale_orders:0c439b hungry_finish_admin_mail:ec4838 hungry_finish_counter_refund:47d6a4 hungry_finish_refund:bc875e
  hungry_free_orders_left:27494b hungry_get_event_capacity:16306e hungry_get_scanner_usage:befe0f hungry_issue_faculty_event_token:5d4e39
  hungry_keep_faculty_event_serial_immutable:4addb5 hungry_mark_due_orders_ready:d866fa hungry_mark_order_paid:0b426f hungry_mark_order_ready:0199e0
  hungry_mark_order_uncollected:d87c21 hungry_mark_support_seen:c49ef5 hungry_open_refund:2f501e hungry_order_past_closing:d8763a
  hungry_owner_credentials_require_approved:5d5243 hungry_owner_hand_over:383b1f hungry_place_event_order:db6471 hungry_place_order:663473
  hungry_publish_faculty_event:2fd38e hungry_raise_alert:697c26 hungry_recover_counter_order:48638d hungry_refund_subscription:4fa04c
  hungry_release_order:dacdbc hungry_release_scanner_usage:3aac55 hungry_request_admin_mail:1cbe53 hungry_request_canteen_location:99733d
  hungry_request_faculty_event_tokens:6e53f8 hungry_request_forgotten_refunds:b14acf hungry_request_payment_expiry:69d61e
  hungry_reserve_scanner_usage:9ab2ac hungry_reset_staff_code:6ff322 hungry_resolve_faculty_event_capacity_request:529cff
  hungry_resolve_faculty_event_token_request:090fb4 hungry_restore_paid_order:b3be48 hungry_review_canteen_location:ce349c
  hungry_review_faculty_event_quotation:e76e53 hungry_review_faculty_event_request:a6880d hungry_send_pickup_reminders:b33fa9
  hungry_send_subscription_reminders:1c088f hungry_set_staff_payments:df59f4 hungry_set_staff_status:a59ced hungry_staff_collect_event_token:37f587
  hungry_staff_collect_order:047d10 hungry_staff_confirm_payment:7a74dd hungry_staff_hand_over:77eb2b hungry_staff_mark_ready:b739d1
  hungry_staff_recover_order:25e7c7 hungry_staff_undo_ready:af0b51 hungry_start_staff_session:647e99 hungry_start_subscription:3baf5b
  hungry_submit_faculty_event_quotation:078344 hungry_subscribed_until:cd332e hungry_sync_event_token_status:cecc52 hungry_undo_ready:fa48c0
  hungry_unpaid_orders_due:65c000 hungry_update_faculty_event_served_quantities:b608a7 hungry_update_staff:8eeab1 hz_activity_application:bfda1e
  hz_activity_canteen:258c5f hz_activity_email:357603 hz_activity_event:a26fdb hz_activity_event_token:7b9348 hz_activity_location:1be112
  hz_activity_order:bb3373 hz_activity_payment:a21967 hz_activity_profile:26d172 hz_activity_refund:a8fcd4 hz_activity_support:323e90
  hz_activity_webhook:0a1178 hz_business_days_after:2f609e hz_canteen_day_over:b1f558 hz_canteen_is_approved:a44da7 hz_check_event_organizer:adf130
  hz_claim_push_delivery:8f3812 hz_collect_at:5763b9 hz_counter_key:326e9e hz_create_notification:cf4103 hz_faculty_event_code:c629f8
  hz_food_time_end:edd7c8 hz_guard_order_end:3a5f84 hz_guard_refund:4ff6d6 hz_hold_counter_order:e83cef hz_log_activity:9e12ec hz_mark_parts:f23891
  hz_notify_canteen_application:c3134a hz_notify_event_participants:da8b97 hz_notify_expired_payment_order:742f85 hz_notify_faculty_event:ca8079
  hz_notify_faculty_event_capacity_request:d0b15c hz_notify_faculty_event_more_places:fae361 hz_notify_faculty_event_token_request:c819c6
  hz_notify_order_change:516d48 hz_notify_order_end:6e3b48 hz_notify_refund_change:a125e0 hz_notify_support:a7497a hz_open_timeout_refund:1850c8
  hz_order_has_counter:8a11ed hz_own_staff:b7720d hz_parts_open:62fc6f hz_queue_admin_mail:fcf180 hz_queue_cancel_mail:544e79 hz_queue_web_push:1bb00d
  hz_refund_subject:f02747 hz_require_subscription:8a51b7 hz_route_order_counter:c90449 hz_second_step_done:3151d2 hz_set_order_customer_role:7de6b6
  hz_signal_faculty_events:71ed8c hz_signal_staff_orders:8572ec hz_staff_canteen:24ef22 hz_staff_counter:3790bd hz_staff_order:0101b5
  hz_stamp_order_preparing:5b195c hz_start_collect_time:34d505 hz_tell_canteen:72af7a hz_tell_staff:00e8a3 hz_tell_staff_new_order:e9885e
  hz_undo_ready:cb122b hz_working_staff:090969 owns_canteen:2cb52e require_customer_signup_consent:31a765 touch_menu:b8fe10 touch_updated_at:b8fe10
  valid_canteen_hours:95dd8d
$list$, E' \n\r\t'), '\s+', ' ', 'g'), ' ')) AS x),
live_functions AS (SELECT p.proname::text AS name, left(md5(string_agg(md5(regexp_replace(p.prosrc, '\s', '', 'g')), '' ORDER BY md5(regexp_replace(p.prosrc, '\s', '', 'g')))), 6) AS code
  FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace GROUP BY p.proname),
want_tables AS (SELECT split_part(x, ':', 1) AS name, split_part(x, ':', 2)::int AS columns FROM unnest(string_to_array(regexp_replace(btrim($list$
  admin_activity:12 admin_mail_queue:9 business_settings:9 canteen_applications:19 canteen_location_requests:11 canteen_order_collections:9
  canteen_order_signals:3 canteen_owner_credentials:5 canteen_owner_login_limits:4 canteen_settlements:7 canteen_staff:13 canteen_staff_activity:6
  canteen_staff_credentials:4 canteen_staff_sessions:4 canteen_templates:9 canteens:21 coupon_redemptions:8 coupons:16 email_logs:9 event_code_tries:3
  faculty_approvals:5 faculty_event_audit:6 faculty_event_capacity_requests:13 faculty_event_collections:9 faculty_event_signals:2
  faculty_event_token_requests:9 faculty_event_tokens:12 faculty_events:32 food_scans:1 map_service_slots:2 menu_items:15 notifications:9 offline_pos_transactions:10
  operating_expenses:7 order_code_tries:3 order_payment_expiry:4 order_print_events:13 orders:44 payment_events:8 payments:17 profiles:12
  push_notification_deliveries:7 push_subscriptions:8 refunds:29 scanner_usage:5 subscription_plans:8 subscriptions:23 support_requests:19
  user_favourites:3 user_language_preferences:3 user_roles:3
$list$, E' \n\r\t'), '\s+', ' ', 'g'), ' ')) AS x),
live_tables AS (SELECT table_name::text AS name, count(*)::int AS columns FROM information_schema.columns WHERE table_schema = 'public' GROUP BY 1),
want_jobs AS (SELECT x AS name FROM unnest(string_to_array(regexp_replace(btrim($list$
  hungry-admin-activity-cleanup hungry-admin-mail hungry-admin-mail-cleanup hungry-counter-payments hungry-counter-payments-log-cleanup
  hungry-expire-stale-payment-orders hungry-forgotten-orders hungry-late-orders hungry-late-orders-log-cleanup hungry-order-signals-cleanup
  hungry-pickup-notices hungry-pickup-notices-log-cleanup hungry-staff-activity-cleanup hungry-subscription-reminders hungry-uncollected-orders
  hungry-uncollected-orders-log-cleanup hungry-unpaid-orders hungry-unpaid-orders-log-cleanup
$list$, E' \n\r\t'), '\s+', ' ', 'g'), ' ')) AS x),
problems AS (
  SELECT 'Functions' AS part, w.name || CASE WHEN l.name IS NULL THEN ' (missing)' ELSE ' (different version)' END AS problem
    FROM want_functions w LEFT JOIN live_functions l USING (name) WHERE l.code IS DISTINCT FROM w.code
  UNION ALL SELECT 'Tables', w.name || CASE WHEN l.name IS NULL THEN ' (missing)' ELSE ' (' || (w.columns - l.columns) || ' columns missing)' END
    FROM want_tables w LEFT JOIN live_tables l USING (name) WHERE coalesce(l.columns, 0) < w.columns
  UNION ALL SELECT 'Row level security', c.relname::text || ' (off)' FROM want_tables w JOIN pg_class c ON c.relname = w.name AND c.relnamespace = 'public'::regnamespace WHERE NOT c.relrowsecurity
  UNION ALL SELECT 'Schedules', w.name || CASE WHEN j.jobname IS NULL THEN ' (missing)' ELSE ' (off)' END FROM want_jobs w LEFT JOIN cron.job j ON j.jobname = w.name WHERE j.active IS NOT TRUE
  UNION ALL SELECT 'Private canteen email', 'customers can read contact_email' WHERE has_column_privilege('authenticated', 'public.canteens', 'contact_email', 'SELECT'))
SELECT part, CASE WHEN count(problem) = 0 THEN 'READY' ELSE 'CHECK' END AS result, coalesce(string_agg(problem, ', ' ORDER BY problem), checked) AS detail
  FROM (VALUES ('Functions', (SELECT count(*) FROM want_functions) || ' checked'), ('Tables', (SELECT count(*) FROM want_tables) || ' checked'), ('Row level security', (SELECT count(*) FROM want_tables) || ' tables checked'),
               ('Schedules', (SELECT count(*) FROM want_jobs) || ' checked'), ('Private canteen email', 'hidden from customers')) AS parts(part, checked)
  LEFT JOIN problems USING (part) GROUP BY part, checked ORDER BY part;
