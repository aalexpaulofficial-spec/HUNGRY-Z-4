# Hosted Supabase Auth templates

These HTML files are the branded templates for Supabase Auth. The hosted project does not read them directly from this repository; copy each file into **Supabase Dashboard → Authentication → Email Templates** for the matching template.

Configure **Supabase Dashboard → Authentication → SMTP Settings** to send through Resend:

- Sender name: `HUNGRY Z`
- Sender email: `no-reply@hungryz.in`
- Host: `smtp.resend.com`
- Port: `465` (implicit TLS)
- Username: `resend`
- Password: the Resend API key, stored only in Supabase's secret SMTP field

Do not configure Gmail SMTP or use a Gmail sender. This Auth SMTP configuration is separate from the application's Vercel `SMTP_*` environment variables.

## URL Configuration

Set the Site URL to:

`https://hungryz.in`

Add these Redirect URLs (the exact reset path and the app-wide redirect pattern):

`https://hungryz.in/reset-password`

`https://hungryz.in/**`

Keep `https://www.hungryz.in/**` as well while the `www` hostname remains active, because existing signup links may use that origin.

Keep any required local development URLs. Remove obsolete entries for `https://hungryofficial.vercel.app` and `https://hungryzq.vercel.app` after confirming they are no longer in use.

The app's password reset request sends the exact redirect `https://hungryz.in/reset-password`. Signup confirmation also uses the production site origin.

## Authentication templates

| Supabase template | File | Suggested subject |
| --- | --- | --- |
| Confirm signup | `confirmation.html` | Confirm your HUNGRY Z email |
| Reset password | `recovery.html` | Reset your HUNGRY Z password |
| Invite user | `invite.html` | You are invited to HUNGRY Z |
| Magic link | `magic_link.html` | Your HUNGRY Z sign-in link |
| Change email | `email_change.html` | Confirm your new HUNGRY Z email |
| Reauthentication | `reauthentication.html` | Verify your HUNGRY Z account |

## Security notifications

The matching branded templates are `password_changed_notification.html` and `email_changed_notification.html`. Enable the corresponding notifications in Supabase only if they are currently part of the product's auth policy.

The account verification and recovery templates retain Supabase's `{{ .ConfirmationURL }}` tokenized URL. Supabase still owns verification and SMTP delivery; the page links to `https://www.hungryz.in` after verification.
