# Site Attendance: progress report

Date: 14 December 2026 · Branch: `feature/construction-v1` · Pushed, pull request open (not merged).

## What the client asked for

A UAE construction company that marks attendance by hand today:

- Every worker gets a QR card. HR or the Owner create and print the cards.
- The site guard scans the card with their own phone at the gate: once in the morning, once at the end of the day.
- Site internet is unreliable, so the scanner has to work offline.
- HR and the Owner see everything, add workers to any site, fix days and export the month.
- The Owner and HR invite other people by email and decide exactly what each person may do, and on which sites.
- Sites can be changed. We start with 5 UAE sites.
- The whole app is in English and Arabic.

## What is built

### Screens

| Screen | Who sees it | What it does |
|---|---|---|
| Sign in / Forgot password / Welcome | Everyone | Sign in; reset a password by email; invited people set their password on the Welcome page |
| Today | Anyone allowed to see attendance | Live view: on site now, not arrived, late, left. Night shifts from yesterday and missing check-outs are flagged |
| Scan cards | Anyone allowed to scan | Phone camera scanner. First scan = check in, next = check out. Shows the worker's photo and name. A lost card can be handled by typing the number (asks "Is this the person?" first) |
| Workers | Anyone allowed to see attendance | List, search, filter by site, add and edit workers, export to Excel/CSV, pick workers to print cards |
| One worker | Same | Details, photo, the month day by day, fix a day (a reason is required and every change is kept in a history), replace a lost card, mark as left, rehire |
| Print cards | Owner, HR, people allowed to manage workers | A4 sheet (10 cards) or card-printer size (85.6 × 54 mm). Company name in English and Arabic, photo, QR |
| Reports | Anyone allowed to see attendance | Month totals per worker. Excel file with 3 sheets: summary, month grid (one letter per day), daily details. CSV and print too |
| People & access | Owner and HR | Invite by email, by link (e.g. WhatsApp) or with a password. Ready-made levels (HR, Site manager, Supervisor, Gate guard, Viewer) or custom. Choose sites. Resend invite, reset password, switch access off, remove |
| Settings | Owner and HR | Company name (English and Arabic), employee number prefix, time zone, repeat-scan window, sites, holidays, working rules |

### Offline scanning (for the guard)
- The app is saved on the phone after the first visit, so it opens without internet.
- The site's workers, card codes and photos are kept on the phone, so the guard still sees who it is.
- Scans made offline are saved on the phone and sent automatically when the internet comes back, oldest first. The server saves each scan only once, even if it is sent twice.
- The phone's clock is corrected with the server's time, so a phone with the wrong time still records the right time.

### Security
- Each person only sees and changes what their access allows. **The database itself enforces this**, not just the screens.
- Attendance can only be changed through two database functions: scanning, and fixing a day with a reason.
- Nobody can change the Owner, give themselves more access, or make another Owner.
- Public sign-up is off: people only join by invite.
- Replacing a card stops the old QR code at once.

### Other
- Full Arabic, with the layout mirrored right-to-left. The Arabic font is IBM Plex Sans Arabic.
- Works on phones (bottom menu) and computers (side menu). Dark and light themes.
- A new README explains setup and how to go live.
- `supabase/setup.sql`: the whole database in one file for a new Supabase project, with no sample data.

## How it was tested (on this computer)

| Test | Result |
|---|---|
| Database rules and functions: 48 checks (scans in/out, repeat scans, night shift, offline and late-arriving scans, replaced card, worker who left, every role's limits, fixing days, settings) | All pass |
| Signed-out visitor can read or do nothing | Pass |
| Browser: sign in as all 5 test people, open every allowed page, try blocked pages | 0 problems, no errors |
| Browser: add worker → print card → scan by number → offline scan → sent when back online → fix a day → Excel export → Arabic | All 13 checks pass |
| Arabic layout on computer and phone sizes, 7 pages each | All correct |
| Invite by link | Works |
| **Invite by email** | **Failed. Cause not found yet** |

### Bugs found by testing and fixed
1. The access rules did not load in the database (a type mistake in 14 rules).
2. The sample data did not load (a date type mistake).
3. Every pop-up window that needs to know who is signed in crashed (Add worker, invite, edit person, fix day).
4. Arabic pages showed blank: a hidden link made the page 11,000 pixels wide when right-to-left.
5. A very long same-day shift would have had its check-out ignored.
6. Photo uploads would fail on plain-http pages.
7. Small text fixes: "1 cards", "1 workers" and similar, cut-off search hints, dates and site names wrapping.

## How to run it on this computer

1. Open **Docker Desktop** and wait until it says it is running.
2. In VS Code, open a terminal in the `Attendance-System` folder and run:
   ```
   npx supabase start
   npm run dev
   ```
3. Open **http://localhost:5180**. The password for every test login is **`LocalTest123`**:
   - `owner@local.test`: everything
   - `hr@local.test`: everything
   - `manager@local.test`: North Site and Warehouse, can fix days and export
   - `guard@local.test`: scanner only, North Site
   - `viewer@local.test`: South Site, view only
4. Emails sent locally (invites, password resets) go to http://localhost:55324 instead of real inboxes.

Port notes:
- The app uses port 5180 and the local database uses 55320–55329, so neither clashes with other local projects.
- On a PC with 8 GB of memory, close Chrome before starting Docker, or Docker may crash.

## What is left

### Before it can go live
1. **Fix "invite by email".** It failed in the local test. Invite by link and by password work.
2. **Owner's own test** at localhost (see the list above).
3. ~~Commit and open a pull request~~ Done.
4. **A Supabase project for this client.** Decide whose account it lives in: Moaz's existing project or a new one. In that project:
   - Run `supabase/setup.sql` once.
   - Create the Owner's login and run `select public.set_owner('owner@company.com', 'Owner Name');`.
   - Turn off public sign-up.
   - Set the site address and redirect URLs.
   - Connect a real email sender (e.g. Resend).
   - Paste the two email templates.
   - Deploy the `admin-users` function.

   All of these steps are in the README.
5. **Vercel settings.** Point `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (Production and Preview) at that project. Today they point at Moaz's old database, which does not have the new tables.
6. **Test on a real phone.** Phones only allow the camera on `https`, so the scanner can only be tried on a phone after it is deployed (the Vercel preview link works).
7. **Client details.** Enter:
   - the real company name in English and Arabic (it says "NEC" now)
   - the real site names (the 5 starting sites are examples)
   - the workers and their photos

   Then print the cards.

### Not tested in the browser yet (the database rules for them are tested)
- Uploading a worker photo.
- Editing a person's access, switching access off, removing a person, resending an invite.
- Editing sites, holidays and working rules in Settings.

### Left for later (on purpose)
- Working hours and shifts: kept as the defaults for now, as agreed.
- Importing many workers at once from Excel: not built. Workers are added one by one.
- My test scripts are in a temporary folder on this PC, not in the project. They can be added to the project later.
- Employee numbers can skip a number now and then (e.g. NEC-0041 then NEC-0043). Numbers never repeat, so this is harmless.

## Pull request or merge to main?

**Open a pull request, do not merge straight into main.**

- The repo belongs to Moaz, and his earlier change also went in through a pull request (#1). He should see and approve a change this big. It replaces most of the app and deletes the old pages.
- Vercel deploys `main` to the live site. Its settings still point at Moaz's old database, which has none of the new tables. Merging now would break the live site.
- A pull request gets a Vercel **preview link**, which is `https`. That is how the scanner gets tried on a real phone before anything goes live. This only works once the Preview settings in Vercel point at the new database (step 5 above).

Order:
1. Owner tests locally.
2. Commit and push the branch.
3. Open the pull request.
4. Set up the client's database and Vercel Preview settings.
5. Test the preview link on a phone.
6. Moaz reviews.
7. Set the Production settings and merge.

## Update, 26 December 2026: payroll (branch `feature/nec-payroll`, not merged)

The client sent their employee list and a month's salary sheet. This branch:

- Removes the test accounts and sample data.
- Adds visa companies, designations, site types (office, camp, yard, workshop, project, manpower rental), salary packages, payroll months, typed amounts and per-project line overrides to the database.
- Adds the **Payroll** page, which works out the month from attendance and packages with the client's formula and exports it in their layout. A month can be made final (locked) and reopened.
- Adds `npm run nec:import`, which loads the client's people and rebuilds that month from their sheet (the spreadsheets and the SQL it writes are never committed).

Checked against the client's sheet: nearly everyone matches to the fils; the few differences are errors in the sheet itself (overtime at the wrong rate, hand rounding). These and the assumptions made where the sheet was unclear are written up for the client in a separate document. Anything they answer differently can be changed in Settings → Working rules → Payroll, or in `src/lib/payroll.ts`.

Still to do for payroll:
- Run the new migration (or `setup.sql` on a new project) and the import on the real Supabase project.
- The client to confirm the assumptions (paid public holidays, extra overtime after 10 h, mess days, leave pay as an adjustment).
- Fix by hand what the import reports as notes: a few people whose visa company in the list is a site name, and one WPS amount the sheet works out with a formula.
