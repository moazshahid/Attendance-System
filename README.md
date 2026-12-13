# Attendance-System

Multi-office staff attendance app: check in and out with GPS or badge scans, approve corrections and overtime, monthly timesheets, reports with CSV/Excel export, and role-based access.

## Stack

| Part | Used here | Cost now |
|---|---|---|
| Frontend | Vite + React 19 + TypeScript | free |
| Styling | Tailwind CSS 4 (theme tokens + utilities) with the app's own component CSS | free |
| Routing | React Router 7, every page guarded by role | free |
| Database, auth, access rules | Supabase: Postgres + Auth + Row Level Security | free tier |
| Server functions | Supabase Edge Function `admin-users` (create people, set passwords, remove people) | free tier |
| Hosting | Vercel, with a preview link for every branch | free (Hobby) |
| Exports | CSV built in; Excel through SheetJS, loaded only when someone exports | free |
| Email | Supabase's built-in email for now (password reset). Resend later for production | free |

Still to do: a month-end report Edge Function, Resend for email, and moving scan photos from the database into Supabase Storage.

## Folder map

```
index.html                 Vite entry
src/
  main.tsx, App.tsx        start-up and routes (signed-out routes, role-guarded app routes)
  auth/AuthProvider.tsx    Supabase session, the signed-in person's profile, loading their data
  data/api.ts              every read and write to Supabase
  data/store.ts            in-memory copy of what the person may see; useDb() re-renders on change
  data/viewState.ts        filters and tabs that survive moving between pages
  lib/                     domain logic: rules.ts (hours, overtime, status), access.ts (roles),
                           clock.ts (company time zone), badges.ts (QR), exports.ts, format.ts
  layout/AppShell.tsx      sidebar, top bar, mobile bottom bar, demo bar
  components/              shared UI: ui.tsx, Overlay (toasts, dialogs), charts, location picker, photos
  pages/                   one file per page; pages/auth/ holds sign-in, register, reset, signed-out
  styles/                  tokens, base, layout, components, pages, auth CSS
supabase/
  migrations/              schema, access rules (RLS), sample-data generator
  seed.sql                 offices, 100 employees, 8 test accounts (generated)
  setup.sql                migrations + seed in one file for the SQL Editor (generated)
  functions/admin-users/   Edge Function for account administration
scripts/build-setup-sql.mjs  regenerates seed.sql and setup.sql (npm run db:setup-sql)
```

## How data and access work

- The browser only ever uses the public anon key. **Row Level Security decides which rows reach each person**: an employee gets only their own records, a manager only their offices, a supervisor only their team, a gatekeeper only their site's worker list. Hiding a page in the UI is a convenience; the database is the real boundary.
- Employees check in and out through the `self_mark` database function, which stamps the server's time. They cannot write attendance rows directly.
- "Today" is the company's day in the time zone stored in `app_settings.timezone` (default Asia/Dubai), not the viewer's computer clock.
- Creating people and setting passwords needs the service-role key, so it runs only in the `admin-users` Edge Function, which first checks that the caller is the Owner or HR Admin.
- **Sample data:** attendance for May 2026 and the current month is generated in the database. Each time someone opens the app, `demo_tick()` fills in the days since the last visit and moves today forward. People with their own login are not given sample marks for today, so they can check in themselves. **Reset data** in the demo bar (Owner and HR only) rebuilds everything and keeps the accounts.

## Setting it up

### 1. Supabase project

1. Create a project at supabase.com (free tier is fine).
2. Open **SQL Editor**, paste the whole of `supabase/setup.sql`, and run it. This creates the tables, access rules, 100 sample employees, the 8 test accounts and the sample attendance. Run it on a fresh project only; it is not meant to be run twice.
3. **Authentication → Sign In / Providers → Email:** turn **Confirm email** off for the demo, so people who register with an employee number can sign in straight away. Turn it back on before real use.
4. **Authentication → URL Configuration:** set **Site URL** to the Vercel address, and add the preview addresses to **Redirect URLs** (for example `https://attendance-system-*.vercel.app/**`). Password-reset emails link back here.

### 2. Vercel

In the Vercel project, **Settings → Environment Variables**, add for Production and Preview:

| Name | Value |
|---|---|
| `VITE_SUPABASE_URL` | Supabase **Project Settings → API**: Project URL |
| `VITE_SUPABASE_ANON_KEY` | the **anon** / **publishable** key (never the service_role / secret key) |
| `VITE_SHOW_DEMO_ACCOUNTS` | `true` for the demo, `false` for a real rollout |

If the Supabase integration on Vercel already added `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`, those work too. Redeploy after adding them. Without them the site shows a setup page instead of the app.

### 3. Deploy the Edge Function

Needed for **Add person**, **Set new password** and **Remove person** on the Access page. Everything else works without it.

```
npx supabase login
npx supabase functions deploy admin-users --project-ref YOUR-PROJECT-REF
```

The function reads `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`, which Supabase provides to functions automatically.

### Local development

```
npm install
cp .env.example .env.local     # fill in your project URL and anon key
npm run dev
```

After changing a migration, run `npm run db:setup-sql` to regenerate `supabase/seed.sql` and `supabase/setup.sql`.

## Test accounts

All test accounts use the password **`Test@1234`**. The sign-in page lists them for one-click sign-in (hide the list with `VITE_SHOW_DEMO_ACCOUNTS=false`).

| Role | Email | Sees |
|---|---|---|
| Owner | `owner@nec.test` | Everything in every office, manages access |
| HR Admin | `hr@nec.test` | All offices, Settings and Access |
| Office Manager | `manager.a@nec.test` | North Site + Warehouse: dashboard, scan, approvals, reports, badges |
| Office Manager | `manager.b@nec.test` | South Site: dashboard, scan, approvals, reports, badges |
| Supervisor | `supervisor@nec.test` | Own team in Workshop, view only, can scan |
| Gatekeeper | `gatekeeper@nec.test` | Badge scanner at North Site only |
| Viewer | `viewer@nec.test` | South Site, read-only dashboard and reports |
| Employee | `employee@nec.test` | Own day, timesheet and correction requests |

New people can also register with an employee number (for example `NEC-0042`) and start as **Employee**. The `.test` addresses cannot receive email, so "Forgot password" only works for real addresses.

## Free-tier notes

- Supabase free projects pause after a week without use; open the dashboard to resume.
- Scan photos are stored as small JPEG data in the database. That is fine for a demo; move them to Supabase Storage before real use.
- Supabase's built-in email is rate-limited and meant for testing. Switch to Resend (custom SMTP) for production.
