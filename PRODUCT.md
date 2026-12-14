# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
- **Owner and admins** (office, laptop): check who is on site, hours, overtime and pay; add workers, employees, sites and supervisors; export pay to Excel/CSV.
- **Site supervisors** (phone, at the site gate, often outdoors in sunlight): scan workers' QR cards in and out, see their own sites today, fix a missed day.
- **Reception** (laptop or tablet at the front desk): office employees tap their name and enter a PIN to sign in or out.

## Product Purpose
Attendance for a UAE construction company (NEC): QR card scanning at site gates for workers, PIN sign-in at reception for office employees, and hours, overtime and pay worked out from that attendance. Success: every worker's day is recorded without paper, and the owner can see who is where and what payroll will be at a glance.

## Positioning
Built for construction sites specifically: QR cards that work offline at the gate, night shifts, several sites with their own supervisors, and pay from per-person hourly and overtime rates in AED.

## Operating Context
- Gate scanning happens on supervisors' phones, sometimes without internet (scans queue and sync later).
- Reception runs on a shared device left signed in all day.
- Owner/admins work on laptops and export monthly pay to Excel for payroll.

## Capabilities and Constraints
- Stack: React 19, Vite, TypeScript, Tailwind 4, Supabase (auth, Postgres with row-level security, storage). PWA.
- Roles: owner, admin, site supervisor, reception. Access is enforced in the database.
- English and Arabic, with full right-to-left layout in Arabic.
- Light and dark themes; default follows the device setting.
- Printed ID cards with QR codes (credit-card size).

## Brand Commitments
- Company name "NEC" shown as text; no logo file or brand colours exist yet.

## Evidence on Hand
- Sample data only (seed.sql): 5 sites, 40 workers, 8 office employees, test accounts. No real customer data, testimonials or metrics.

## Product Principles
- The gate scan must be fast and unmistakable on a phone in sunlight.
- Numbers people act on (who is missing, hours, pay) come first; everything else is one click away.
- Each role sees only what it needs.
- Arabic is a first-class language, not a translation afterthought.

## Accessibility & Inclusion
- Readable outdoors on phones; status always shown with a word, not only colour.
- Workers and employees with varied literacy: big names, photos/initials, few words on the kiosk.
