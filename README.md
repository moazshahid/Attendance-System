# Site Attendance

QR-card attendance for construction sites. Every worker gets a printed card with a QR code. The site guard scans the card with a phone at the gate when the worker arrives and again when they leave. HR and the Owner see who is on site, fix days, and export the month to Excel. The whole app works in English and Arabic.

## What each person can do

| Who | What they get |
|---|---|
| Owner | Everything, on every site. Cannot be removed or limited. |
| HR | Everything the Owner has: workers, cards, reports, people & access, settings. |
| Everyone else | Only what the Owner or HR switch on, only on the sites they pick: **Scan cards**, **See attendance**, **Fix days**, **Add and edit workers**, **Export**. Ready-made levels: Manager, Supervisor, Guard, Viewer, or Custom. |

The database enforces these limits (Row Level Security). Hiding a page is only for convenience.

## How it works

- **Cards.** Each worker has a secret card token. The QR holds `ATS:` plus that token, never the name or number. **Replace card** makes a new token and the old card stops working at once (lost or stolen cards).
- **Scanning.** First scan of the day = check in, next scan = check out. Scanning the same card again within the "ignore repeat scans" window (Settings, default 2 minutes) is ignored. A worker still checked in from the night before is checked out, so night shifts work.
- **No internet on site.** The scanner keeps a copy of the site's workers on the phone. Scans made offline are saved on the phone with the time they happened and are sent automatically, oldest first, when the phone is online again. Each scan has its own id, so the server never counts one twice. The app itself is cached on the phone after the first visit.
- **Time.** "Today" is the company's day in the company time zone (Settings, default Asia/Dubai), not the phone's.
- **Fixing a day.** HR, the Owner and people with **Fix days** can set check-in/out times, mark leave or absent, or clear a day. A reason is required, and every change is kept in the worker's change history.
- **Payroll.** Each person has a monthly salary package (basic, transport, housing, mess, contract salary, WPS) that applies from the month it starts. The **Payroll** page (Owner and admins) works out the month the way NEC's salary sheet does:
  - Basic covers `Paid days a month` (26) with `Overtime in basic` (2 h) a day. Normal-hours basic = basic × 208 / 273, unless the package says basic is for normal hours only.
  - Per project the person worked at: earned basic = normal basic / 26 × days; OT pay = normal basic / 208 × (days × 2 × 1.25 + extra OT × 1.25) + (basic + transport + housing) / 260 × holiday hours; allowances = (transport + housing) / 26 × days + mess / days in month × mess days.
  - Net = gross − training − insurance − advance − mess deduction ± adjustments; payable = net − already paid.
  - Days, extra overtime (time past 10 h) and holiday hours come from attendance; mess days = days in the month − missed work days. Any of them can be overwritten per project line, and the accounts team types in deductions, adjustments, WPS, cash and remarks.
  - **Make final** locks the month: attendance and amounts can no longer change, and the figures are saved as they were. **Reopen** unlocks it.
  - **Export salary sheet** gives NEC's layout (office block, site block, totals) and a summary by visa company, site, site type and designation. The numbers in Settings → Working rules → Payroll can be changed.
- **Exports.** One worker's month, or the whole company's month as an Excel workbook with three sheets: summary, month grid (one column per day with a legend) and daily details. CSV and print are also available.

## Folder map

```
src/
  main.tsx, App.tsx       start-up and routes, each page guarded by permission
  auth/AuthProvider.tsx   session, profile, offline start-up from the phone's cache
  data/api.ts             every read and write to Supabase
  data/store.ts           in-memory copy of what this person may see
  data/cache.ts           start-up data kept on the phone for offline use
  i18n/                   en.ts and ar.ts (every text in both languages)
  lib/offline.ts          offline scan queue (IndexedDB) and auto-sync
  lib/rules.ts            hours, late, overtime and day status
  lib/payroll.ts          the salary sheet formula (packages + attendance + typed amounts)
  lib/payrollSheet.ts     the salary sheet export in NEC's layout
  lib/exports.ts, sheetRows.ts   Excel/CSV
  layout/AppShell.tsx     sidebar, top bar, phone bottom bar
  pages/                  Today, Scan, Workers, WorkerPage, Cards, Reports, Payroll, People, Settings
  pages/auth/             sign in, forgot password, welcome (set password from an invite)
supabase/
  migrations/             tables, access rules, scan and edit functions, photo storage, the 5 starting sites
  functions/admin-users/  invites, resend, set password, switch access off, remove (needs the service key)
  templates/              invite and password emails in English and Arabic
  seed.sql                LOCAL ONLY: one owner sign-in for the local stack, no people or attendance
  setup.sql               all migrations in one file for a new project (no sample data)
scripts/build-setup-sql.mjs   rebuilds setup.sql after a migration changes (npm run db:setup-sql)
scripts/nec-import.mjs        turns NEC's spreadsheets into supabase/nec-import.sql (npm run nec:import)
```

## Run it on your computer

Needs Node 20+ and Docker Desktop.

```
npm install
npx supabase start -x studio,postgres-meta,imgproxy,logflare,vector,supavisor,realtime
npx supabase status -o env
```

Create `.env.local` (it is never committed) from the status output:

```
VITE_SUPABASE_URL=http://127.0.0.1:55321
VITE_SUPABASE_ANON_KEY=<ANON_KEY from the status output>
```

Then `npm run dev` and open http://localhost:5180.

- Local sign-in: `owner@local.test`, password `LocalOwner-2026` (made by `supabase/seed.sql`, local stack only). There are no sample people: load NEC's employees with the import below, or add people in the app.
- Invite and password emails are caught locally at http://localhost:55324 (Mailpit).
- To reset the local database: `npx supabase db reset` (it is left with only the local owner sign-in).
- Phones only allow the camera on `https` pages. To scan with a real phone, use the deployed site (or a tunnel); on the computer, `localhost` is allowed.
- The local ports are 55320–55329 (not Supabase's usual 54320–54329), so this project never clashes with another local Supabase, and because Windows often reserves 54xxx ports after WSL restarts. If `supabase start` says "Ports are not available", run `netsh interface ipv4 show excludedportrange protocol=tcp` to see the reserved ranges.
- Invites need the `admin-users` function running locally: `npx supabase functions serve admin-users` in a second terminal.

## Load NEC's employees and November

NEC's two spreadsheets hold salaries, so they are never committed (`*.xlsx` is gitignored).

1. Put `NEC SALARY FOR  SOFTWARE WORKING 21-12-26.xlsx` (employee list) and `NEC SALARY FOR NOV- FINAL 01-12-26.xlsx` (November salary sheet) in the project folder.
2. `npm run nec:import`. It writes `supabase/nec-import.sql` (gitignored) and lists anything it had to guess.
3. Run that file once in the Supabase SQL Editor (or `psql -f` locally). It **removes all workers, attendance, sites and payroll data** and test sign-ins (`@local.test`, except a local owner), then adds the visa companies, designations, sites, 105 people with packages from November 2026, November attendance rebuilt from the salary sheet, and the typed amounts. November stays a draft.
4. Open **Payroll → November 2026** and **Export salary sheet** to compare with NEC's file.

Run it before real scanning starts: running it again later wipes real attendance.

## Put it live

### 1. Supabase

1. Create a new project (choose a region near the UAE, for example Frankfurt or Mumbai).
2. **SQL Editor:** paste the whole of `supabase/setup.sql` and run it once. It creates everything and the 5 starting sites, with no sample data.
3. **Authentication → Users → Add user** for the owner (tick *Auto Confirm User*), then in the SQL Editor:
   `select public.set_owner('owner@company.com', 'Owner Name');`
4. **Authentication → Sign In / Providers:** turn **Allow new users to sign up** off. People only join by invite.
5. **Authentication → URL Configuration:** **Site URL** = the live address (for example `https://attendance.company.com`). Add `https://attendance.company.com/**` and any preview address to **Redirect URLs**. Invite and password links open `/welcome`.
6. **Authentication → Emails → SMTP Settings:** connect a real email sender (for example Resend). Supabase's built-in sender only allows a few emails an hour and is for testing.
7. **Authentication → Emails → Templates:** paste `supabase/templates/invite.html` into **Invite user** and `supabase/templates/recovery.html` into **Reset password**. Subjects: "You have been given access | تمت إضافتك" and "Set your password | تعيين كلمة المرور".

### 2. The admin-users function

Needed for inviting people and the other actions on **People & access**. Everything else works without it.

```
npx supabase login
npx supabase functions deploy admin-users --project-ref YOUR-PROJECT-REF
```

Supabase gives the function `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` itself. The service key never goes into the website.

### 3. Vercel

**Settings → Environment Variables** (Production and Preview):

| Name | Value |
|---|---|
| `VITE_SUPABASE_URL` | Project Settings → API → Project URL |
| `VITE_SUPABASE_ANON_KEY` | the **anon / publishable** key (never the service_role / secret key) |

Redeploy after adding them. Without them the site shows a "not set up" page.

## Cards: printing advice

- **Cards** page: pick workers, choose **A4 sheet** (10 cards per page, cut out and laminate) or **Card printer** (85.6 × 54 mm, the bank-card size for PVC card printers).
- Print at 100% scale (no "fit to page"). Laminated paper cards are cheapest; PVC cards from a card printer last longest on site.
- Add a photo for each worker before printing so the guard can check the face.

## Free-tier notes

- Supabase free projects pause after a week without use. Use a paid plan for a real site.
- Worker photos are shrunk on the device (480 × 480, about 30–60 KB each) and stored privately in Supabase Storage; the free tier holds 1 GB.
