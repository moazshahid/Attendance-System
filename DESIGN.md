---
name: NEC Site Attendance
description: Construction attendance read like a time-clock rack and its punched cards.
colors:
  rack-wall: "#e4e7e1"
  card-stock: "#fbfbf8"
  card-stock-2: "#f3f4ef"
  rule-line: "#d4d9d0"
  rule-line-strong: "#b8c0b5"
  rule-ink-head: "#9fb2c8"
  ink: "#141a17"
  ink-muted: "#4b5650"
  ink-faint: "#5f6a64"
  rack: "#13202e"
  rack-raised: "#1b2b3c"
  rack-text: "#d3dce6"
  rack-muted: "#93a4b6"
  rule-blue: "#1d4f86"
  in-green: "#17703f"
  late-amber: "#8a5300"
  absent-red: "#b3261e"
  out-violet: "#5a3d9e"
  chart-in: "#17703f"
  chart-late: "#c48010"
  chart-absent: "#b3261e"
  night-wall: "#0d1110"
  night-card: "#151a18"
  night-ink: "#e6ebe7"
  night-rule-blue: "#8ab6ec"
typography:
  page-title:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "1.65rem"
    fontWeight: 750
    lineHeight: 1.2
    letterSpacing: "-0.022em"
  section-title:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "1.06rem"
    fontWeight: 700
    lineHeight: 1.2
  body:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "tnum"
  label-caps:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "0.68rem"
    fontWeight: 800
    letterSpacing: "0.09em"
  total:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "2.15rem"
    fontWeight: 800
    lineHeight: 1.05
    letterSpacing: "-0.025em"
  punch:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontWeight: 750
    lineHeight: 1
    letterSpacing: "-0.025em"
    fontFeature: "tnum"
  arabic:
    fontFamily: "IBM Plex Sans Arabic, Archivo, sans-serif"
    fontSize: "15.5px"
rounded:
  stamp: "4px"
  control: "6px"
  button: "7px"
  card: "8px"
  result: "10px"
spacing:
  xs: "6px"
  sm: "10px"
  md: "14px"
  lg: "20px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.rule-blue}"
    textColor: "{colors.card-stock}"
    rounded: "{rounded.button}"
    padding: "0 16px"
    height: "42px"
  button-ghost:
    backgroundColor: "{colors.card-stock}"
    textColor: "{colors.ink}"
    rounded: "{rounded.button}"
    height: "42px"
  input:
    backgroundColor: "{colors.card-stock}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "42px"
  card:
    backgroundColor: "{colors.card-stock}"
    rounded: "{rounded.card}"
    padding: "20px"
  stamp-in:
    textColor: "{colors.in-green}"
    rounded: "{rounded.stamp}"
    padding: "1px 7px"
  rack-nav:
    backgroundColor: "{colors.rack}"
    textColor: "{colors.rack-text}"
    width: "256px"
  rack-slip:
    backgroundColor: "{colors.card-stock}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "40px"
---

# Design System: NEC Site Attendance

## Overview

Every person's day is a time card: punched in, punched out, totals at the foot. The app is the rack of cards by the clock. A dark ink-navy rack holds the menu; the page is the grey-green wall; each panel is a sheet of cool card stock ruled in fine lines with a double rule under its heading. Times the clock recorded are set large in bold Archivo with even-width digits, so they read at arm's length. Everything else is set in one workhorse grotesque, Archivo, because supervisors read this on phones in sunlight and the office reads it all day.

It is an Operate surface: standard navigation, standard controls, dense tables. The world lends palette, type, ruling and one signature move (the punch), never invented affordances. Light and dark both follow the device until the person picks one; dark is the "night shift" rendition with its own steps, not an inversion.

Direction: paper time cards and punch clock (seed:5c6c5a95345fe505), replacing the earlier indigo dashboard look.

## Colors

### Primary
- **Rule blue** (`rule-blue`): the printed ruling ink. Primary buttons, focus rings, links, the current selection. Never decoration.
- **Rack** (`rack`, `rack-raised`, `rack-text`, `rack-muted`): the menu column, the phone tab bar, the sign-in clock face and the "All sites" summary card.

### Neutral
- **Rack wall** (`rack-wall`) is the page; **card stock** (`card-stock`, `card-stock-2`) is every panel, table header and inset; **rule lines** (`rule-line`, `rule-line-strong`) draw borders and table rules; `rule-ink-head` underlines table headers.
- Text: `ink`, `ink-muted`, `ink-faint`, all at 4.5:1 or better on card stock.

### Status inks
`in-green` = in / present / on site, `late-amber` = late / waiting to send, `absent-red` = absent / error / not allowed, `out-violet` = signed out / leave. Each is used with a tinted ground (~10%) and a 1.5px border at 50% for stamps.

### Named Rules
**One ink, one meaning.** A status ink never decorates and is never reused for a series or a category. Every ink comes with a word.

**Chart inks are their own steps.** `chart-in`, `chart-late`, `chart-absent` passed the dataviz validator on card stock; dark mode uses its own validated steps (`#2a8f55`, `#c98a1c`, `#e0544b`). Absences hang below the baseline so red never touches amber.

## Typography

### Hierarchy
- **page-title** for the one h1 per page; **section-title** for card headings.
- **label-caps** for table headers, totals-strip labels, menu group labels and stamps: uppercase, tracked. Arabic drops caps and tracking.
- **total** for the numbers in the totals strip and site cards: Archivo 800, tabular.
- **punch** (Archivo 750, tabular digits, large) for times the clock printed or shows live: the scan result, kiosk cards, the kiosk and top-bar clocks, the sign-in clock. AM/PM is set at about a third of the size. Never for labels, never below about 1.3rem.
- Body is tabular by default (`font-variant-numeric: tabular-nums` on body) so columns of numbers align everywhere.

## Layout

Laptop: 256px rack column plus a content column capped at 1360px, 32px gutters. Phone (<900px): a top bar with menu button, the rack becomes a drawer, and a docked rack-coloured tab bar sits at the bottom. Dashboards open with a totals strip, then a 1.6 : 1 pair (day chart and punch log), then the full sheet. Fixed rem type scale, no fluid type. All direction-sensitive rules use logical properties so Arabic mirrors without overrides; the day chart's time axis stays left to right.

## Elevation & Depth

Paper sits flat on the wall: cards carry a 1px border and a 1px printed edge (`0 1px 0`), no soft drop. A card that lifts on hover (site cards, kiosk cards) gains a short drop shadow. Overlays (menus, dialogs, toasts) take the one large shadow. No glass, no glows.

## Shapes

Small, square-ish corners: 4px stamps, 6px controls and slips, 7px buttons, 8px cards, 10px scan result. Pills only for avatars and the account button. The double rule (`3px double rule-line-strong`) under card headings, dialog titles and card tops is the world's signature line.

## Components

- **Rack menu:** one paper **slip** slides (GSAP, expo-out, 0.36s) to the current item, so the current page reads as a card pulled from the rack; a punched hole marks its end.
- **Totals strip:** one card divided into cells by 1px rules, each cell a caps label with a small status-ink icon, an 800-weight number and a muted note. It replaces separate floating stat cards.
- **Stamp (badge):** caps word in a 4px box with a 1.5px border and a small square of ink. Status is never shown by colour alone.
- **Tables / sheets:** ruled columns, caps header with a blue underline, double rule above the totals footer, 4% blue tint on row hover.
- **The punch:** when a scan or kiosk sign lands, its time prints big and soft then sharp (scale 1.45→1, blur 6→0, −4°→0) and the card takes a 3px press. Honors reduced motion.
- **Kiosk card:** code and state stamp on top, photo and name, then IN / OUT punch slots.
- **Segmented tabs:** one slip slides under the chosen option (250ms smooth-out), falling back to a static highlight when the options wrap.
- **Notes:** full border, tint and a masked leading icon.
- **Day chart:** columns per day, on-time and late stacked with a 2px gap, absences below the line, dashed outlines for days still to come, a readout line for the hovered or focused day.

## Do's and Don'ts

- Do use the motion tokens (80/150/250/350/500ms, `cubic-bezier(.22,1,.36,1)`) and keep motion to state changes.
- Do print a recorded time with the punch; do keep every other number in Archivo.
- Do keep a word on every status.
- Don't add eyebrow or kicker labels above headings.
- Don't draw side bars on boxes, gradient text, glass or glow blobs.
- Don't use text glyphs (✓ ✕ ⌫ ↑) as icons; use the Icon set or CSS-drawn marks.
- Don't use bounce or elastic easing.
