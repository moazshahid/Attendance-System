---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: ["src/layout/AppShell.tsx"]
---

# Surface brief: whole app (UI overhaul)

Scope: every authenticated screen plus sign-in: Workers and Employee dashboards, Site dashboard and today board, Reception kiosk, Scan, People, Settings, Worker page, QR cards.
Mode: Operate.
Audience: owner/admins on laptops; supervisors on phones at the gate in sunlight; reception on a shared tablet.
Job: record and read attendance fast; the gate scan and the kiosk sign are unmistakable.
Constraints: existing function, routes, roles, EN/AR right-to-left, light and dark (follow device), printed CR80 cards, offline scan.
Run: unattended (decision page could not be answered in this session); assigned direction built, assumptions stated to the user.

## Direction contract

THESIS: Every person's day is a time card: punched in, punched out, totals at the foot. The app reads like a time-clock rack and its cards, not like a SaaS analytics template (indigo accent, glow blobs, icon-tile stat cards).

OWN-WORLD: Cool card stock (#fbfbf8) on a grey-green rack wall (#e4e7e1); a deep ink-navy rack (#13202e) holds the menu; blue rule ink (#1d4f86) for structure and primary actions. Ink semantics, one meaning per ink: green = in/present, amber = late/waiting, red = absent/error, violet = signed out/leave. Cards are ruled sheets with a double rule under the header, small corners, condensed caps labels. Punched times print in a dot-matrix face (Doto); everything else is Archivo. Raise (from Ikeda datamatics, declined): data at full density and contrast; numbers carry the page. Raise (from orienteering map, declined): every ink has exactly one meaning, never decoration. Raise (from Saville catalog sleeve, declined): a strict grid in which the card number is a typographic element.

STORY: The owner sees who is in, hours, overtime and pay in one totals strip, then each person's row. The supervisor scans a badge and gets a stamped time and a word they can read at arm's length. Reception staff tap their card, type a PIN and see their time printed.

FIRST VIEWPORT: Workers dashboard: rack on the left with the active card pulled out; page title with month; a totals strip of four ruled cells (on site now, hours, overtime, pay); a daily punch chart beside today's punch log; then the ruled pay sheet. Primary action "Add worker" sits top-right in the header.

FORM: Paper time cards and punch clock, position 4 of 7 grounded candidates, seed:5c6c5a95345fe505.

FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

Signature interaction: the punch. A scan, kiosk sign or punch log entry stamps its time onto the card (scale 1.3 to 1, blur to sharp, short press of the card). Shell motion: the pulled-out card slides between menu slots.
