# Attendance-System

Multi-office staff attendance app: check in and out with GPS or badge scans, approve corrections and overtime, monthly timesheets, reports, and role-based access.

## Signing in

Open the site and sign in, or create an account with an employee number (for example `NEC-0042`). New accounts start as **Employee**; the Owner or HR Admin can change roles, offices and permissions on the **Access** page. After signing in, each person only ever sees their own account and the pages their role allows; there is no way to switch to another user without signing out and signing in as them.

### Test accounts

All test accounts use the password **`Test@1234`**. The sign-in page also lists them for one-click sign-in.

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

## Where data is stored

Accounts, roles, office access and permissions are kept in a small local database in the browser (`localStorage`), so they persist across reloads on the same browser and device. Passwords are stored only as salted PBKDF2-SHA256 hashes. **Reset accounts** on the sign-in page restores the eight test accounts.

This is a stand-in until there is a real backend: data is not shared between browsers or devices, and anyone with access to the browser's developer tools can change it, so it is not a security boundary. Attendance figures are generated sample data and reset on reload.
