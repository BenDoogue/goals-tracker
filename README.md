# Goals

A mobile-first goals checklist PWA for Ben. Weekly targets you tick off, a dashboard of progress, and push reminders about unmet weekly targets. Data lives in Supabase; the site is served from GitHub Pages.

**Live:** https://bendoogue.github.io/goals-tracker/

## Features

- **Week**: tick daily targets (Mon–Sun) or step counters for the current ISO week (Monday start, Pacific/Auckland by default). Move between weeks with the arrows.
- **Dashboard**: this week's completion ring, completion by area (Work, Education, Lifestyle, Health, Money, Projects), current and best streak per target (consecutive ISO weeks fully met), a 12-week trend chart, and year/month goals with editable status.
- **Goals**: overall goal, habits, year and month goals. Add, edit, delete, change level, area and status.
- **Settings**: reminder days/times and time zone (defaults Thursday and Sunday 7 pm Pacific/Auckland), enable notifications, send a test notification, edit weekly targets, sign out.
- Installable on Android (manifest, icons, service worker with an offline app shell).
- Sign-in with email and password. The first time, choose a password and tap **Create account**; no confirmation email is needed. The `goals-signup` Edge Function creates a confirmed account, and a database trigger only allows b.d.doogue@gmail.com to create an account. Sessions persist in local storage. On first sign-in the default goals are added.

## Files

- `index.html`, `styles.css`, `app.js`, `seed.js`: the app (plain HTML/JS, supabase-js from jsDelivr).
- `sw.js`, `manifest.webmanifest`, icons: PWA shell and push handling.
- `supabase/schema.sql`: tables, RLS policies, sign-up restriction and the hourly reminder cron job.
- `supabase/functions/goals-signup/index.ts`: Edge Function that creates the owner's password account without an email confirmation.
- `supabase/functions/goals-reminders/index.ts`: Edge Function that sends Web Push reminders.
- `tools/make_icons.py`: regenerates the icons.

## Backend

Supabase project `goals-tracker` (`rhnqgvzpyxtpkxbmslzr`).

Tables (all with RLS, owner-only policies for `authenticated`, nothing for `anon`): `goals`, `weekly_targets`, `checkins`, `push_subscriptions`, `user_settings`.

The Edge Function reads the VAPID key pair and the cron shared secret from Supabase Vault through `public.goals_get_server_secret`, which only `service_role` can execute. No secret keys are in this repository; the client only contains the publishable key and the public VAPID key.

`pg_cron` calls the function at 5 minutes past every hour. The function checks each user's saved reminder schedule in their own time zone, so daylight saving and travel time zones are handled, and it sends at most one reminder per slot.
