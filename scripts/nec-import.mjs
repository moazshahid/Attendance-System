// Builds supabase/nec-import.sql from NEC's own spreadsheets:
//   - the employee list ("NEC SALARY FOR  SOFTWARE WORKING ....xlsx"): codes, names, company, project, designation
//   - the final salary sheet for a month ("NEC SALARY FOR NOV- FINAL ....xlsx"): packages and that month's figures
//
// The SQL file holds salaries and personal details, so it is ignored by git (like the .xlsx files).
// Paste it into Supabase Dashboard > SQL Editor and press Run, or run it with psql.
//
// What the SQL does, in one transaction:
//   1. Removes every person, scan, attendance day, card, PIN, package and payroll month, the old
//      sample sites, and the @local.test sign-ins (except the Owner's own account).
//   2. Adds NEC's companies, designations and sites, and the 105 employees.
//   3. Sets the working week to Saturday-Thursday (Friday off) and the shift to start at 7:00.
//   4. Adds each person's salary package, starting in the sheet's month.
//   5. Adds that month's attendance, made so that the days, overtime and holiday hours per
//      project are the sheet's, and the month's typed figures (deductions, adjustments, paid,
//      cash, difference, remarks, and mess days where they differ from the app's own count).
//      The month stays a draft, so it can be checked and changed in the app.
//
// Run: npm run nec:import -- [employee list.xlsx] [salary sheet.xlsx] [YYYY-MM]
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as fs from 'node:fs';
import * as XLSX from 'xlsx';

XLSX.set_fs(fs);

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const xlsxFiles = readdirSync(root).filter((f) => /\.xlsx$/i.test(f));
const listFile = process.argv[2] ?? xlsxFiles.find((f) => /SOFTWARE WORKING/i.test(f));
const sheetFile = process.argv[3] ?? xlsxFiles.find((f) => /FINAL/i.test(f));
if (!listFile || !sheetFile) {
  console.error('Put the employee list and the final salary sheet (.xlsx) in the project folder, or pass their paths.');
  process.exit(1);
}

// ---------- reading ----------
const open = (f) => { const wb = XLSX.readFile(join(root, f), { cellFormula: true }); return wb.Sheets[wb.SheetNames[0]]; };
const L = open(listFile), S = open(sheetFile);
const cell = (ws, ref) => ws[ref];
const val = (ws, ref) => cell(ws, ref)?.v ?? null;
const num = (ws, ref) => { const v = val(ws, ref); return typeof v === 'number' ? v : 0; };
const text = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
const comments = (ws, refs) => refs.flatMap((r) => (cell(ws, r)?.c ?? []).map((c) => c.t.replace(/^[^:\n]*:\s*/, '').replace(/\s+/g, ' ').trim())).filter(Boolean);

// The month, from the sheet's title ("SALARY FOR THE MONTH OF NOVEMBER-2026 ...").
const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
const title = text(val(S, 'A2'));
const tm = title.match(new RegExp(`(${MONTHS.join('|')})\\W*(\\d{4})`, 'i'));
const YM = process.argv[4] ?? (tm ? `${tm[2]}-${String(MONTHS.indexOf(tm[1].toUpperCase()) + 1).padStart(2, '0')}` : null);
if (!YM) { console.error('Could not read the month from the sheet title; pass it as YYYY-MM.'); process.exit(1); }
const [Y, M] = YM.split('-').map(Number);
const DIM = new Date(Date.UTC(Y, M, 0)).getUTCDate();

// ---------- cleaning ----------
const fixCode = (c) => text(c).toUpperCase().replace(/^NEC-001\(A\)$/, 'NEC-0001A').replace(/[^A-Z0-9-]/g, '');
const SITE_NAME = { 'L & T': 'L&T', 'LOR-AJM / FARLOO': 'LOR-AJM' };
const siteOf = (p) => { const s = text(p); return SITE_NAME[s] ?? s; };
const SITES = [
  // name, type, client, city
  ['Office', 'office', '', 'Dubai'],
  ['LOR-AJM', 'project', '', 'Ajman'],
  ['GUNAL EW2', 'project', '', ''],
  ['Farloo', 'project', '', ''],
  ['WS', 'workshop', '', ''],
  ['WARSAN CAMP', 'camp', '', 'Dubai'],
  ['L&T', 'rental', 'L&T', ''],
  ['GINCO', 'rental', 'GINCO', ''],
  ['TRWC', 'rental', 'TRWC', ''],
  ['IRC/NCTC', 'rental', 'IRC/NCTC', ''],
];
const COMPANIES = [['DXB', 'NEC Dubai'], ['AUH', 'NEC Abu Dhabi'], ['NEC-TECH', 'NEC Technical'], ['ARBAB', 'Arbab']];
// One spelling per job title. Keys are the spreadsheet's text, lower case, spaces collapsed.
const DESIGNATION = {
  'accountant': 'Accountant', 'admin. assistant': 'Admin Assistant', 'astt.sur.': 'Assistant Surveyor',
  'bobcat oper.': 'Bobcat Operator', 'bobcat opp.': 'Bobcat Operator', 'bobcat / shovel opp.': 'Bobcat / Shovel Operator',
  'bus driver': 'Bus Driver', 'ceo': 'CEO', 'carpenter / cook': 'Carpenter / Cook', 'carpenter': 'Carpenter', 'chargehand': 'Chargehand',
  'clerk': 'Clerk', 'cook help.warsan': 'Cook Helper', 'cook helper-sajjah': 'Cook Helper', 'diesel tanker driver': 'Diesel Tanker Driver',
  'dozer operator': 'Dozer Operator', 'driver': 'Driver', 'druaghtsman': 'Draughtsman', 'engineer': 'Engineer',
  'exc. operator': 'Excavator Operator', 'excavator optr.': 'Excavator Operator', 'foreman': 'Foreman',
  'gr./shvl. opp.': 'Grader / Shovel Operator', 'heavy vehicle mechnic.assist': 'Heavy Vehicle Mechanic Assistant',
  'helper / operator': 'Helper / Operator', 'helper/operator': 'Helper / Operator', 'helper / steel fixer': 'Helper / Steel Fixer',
  'helper ~ htv driver': 'Helper / HTV Driver', 'helper': 'Helper', 'labour/roller opt': 'Labour / Roller Operator',
  'm.d.': 'Managing Director', 'm.g.a.': 'M.G.A.', 'mason': 'Mason', 'mech helper': 'Mechanic Helper', 'mechanic': 'Mechanic',
  'mechnical in caharge': 'Mechanical In-charge', 'operator': 'Operator', 'pm': 'Project Manager', 'pro': 'PRO', 'plumber': 'Plumber',
  'qty. sur.': 'Quantity Surveyor', 'roller operator': 'Roller Operator', 'safety officer': 'Safety Officer', 'sales officer': 'Sales Officer',
  'sales': 'Sales', 'scaffolder': 'Scaffolder', 'shovel operator': 'Shovel Operator', 'shovel opp.': 'Shovel Operator',
  'shovel optr.': 'Shovel Operator', 'shovel/roller operator': 'Shovel / Roller Operator', 'site engineer': 'Site Engineer',
  'six wheel driver': 'Six Wheel Driver', 'steel fixer': 'Steel Fixer', 'steel fixer - cook warsan': 'Steel Fixer / Cook',
  'supervisor': 'Supervisor', 'survey helper': 'Survey Helper', 'surveyor': 'Surveyor',
};
const designationOf = (d) => {
  const k = text(d).toLowerCase();
  if (!k) return null;
  if (!DESIGNATION[k]) { console.warn(`New designation kept as written: "${text(d)}"`); return text(d); }
  return DESIGNATION[k];
};

// ---------- the employee list ----------
const people = [];
const range = XLSX.utils.decode_range(L['!ref']);
for (let r = 4; r <= range.e.r + 1; r++) {
  const code = val(L, `B${r}`);
  if (!code || !/^NEC/i.test(String(code))) continue;
  const company = text(val(L, `C${r}`)).toUpperCase();
  people.push({
    row: r, code: fixCode(code), rawCode: text(code), name: text(val(L, `E${r}`)),
    company: COMPANIES.some(([c]) => c === company) ? company : null, rawCompany: company,
    site: siteOf(val(L, `D${r}`)) || null, designation: designationOf(val(L, `F${r}`)),
  });
}

// ---------- the salary sheet ----------
// Rows from 4 to "TOTAL SALARY AMOUNT". The office block ends at its "Total" row. A row with
// no employee number continues the person above (a second project in the same month).
const sheet = new Map();
const sr = XLSX.utils.decode_range(S['!ref']);
let section = 'office', last = null;
for (let r = 4; r <= sr.e.r + 1; r++) {
  const b = text(val(S, `B${r}`));
  if (/^TOTAL SALARY/i.test(b)) break;
  if (/^total/i.test(b)) { section = 'site'; last = null; continue; }
  const proj = siteOf(val(S, `D${r}`));
  const fO = cell(S, `O${r}`)?.f ?? '';
  const ex = fO.match(/\+\s*\(\s*([\d.]+)\s*\*\s*([\d.]+)\s*\)/);
  const fT = cell(S, `T${r}`)?.f ?? '';
  const mess = fT.match(/K\d+\/(\d+)\*([\d.]+)/);
  const line = {
    site: proj || null, days: num(S, `M${r}`), holiday: num(S, `P${r}`), extra: ex ? Number(ex[1]) : 0,
    messDen: mess ? Number(mess[1]) : DIM, messN: mess ? Number(mess[2]) : null,
  };
  if (/^NEC/i.test(b)) {
    const fH = cell(S, `H${r}`)?.f ?? '';
    last = {
      row: r, code: fixCode(b), name: text(val(S, `E${r}`)), section, lines: [line],
      basic: num(S, `G${r}`), transport: num(S, `I${r}`), housing: num(S, `J${r}`), mess: num(S, `K${r}`),
      otInBasic: /G\d+\/273\*208/.test(fH) || (val(S, `G${r}`) == null && val(S, `H${r}`) == null),
      contract: num(S, `AE${r}`), wps: num(S, `AF${r}`), wpsFormula: !!cell(S, `AF${r}`)?.f,
      training: num(S, `V${r}`), insurance: num(S, `W${r}`), advance: num(S, `X${r}`), messDed: num(S, `Y${r}`),
      adjPlus: Math.max(0, num(S, `Z${r}`)), adjMinus: num(S, `AA${r}`) + Math.max(0, -num(S, `Z${r}`)),
      paid: num(S, `AC${r}`), cash: val(S, `AG${r}`), difference: num(S, `AH${r}`), remark: text(val(S, `AI${r}`)),
      net: num(S, `AB${r}`), netIsTyped: typeof val(S, `AB${r}`) === 'number' && !cell(S, `AB${r}`)?.f,
      payable: num(S, `AD${r}`), notes: comments(S, [`G${r}`, `H${r}`, `I${r}`, `J${r}`, `K${r}`]),
    };
    sheet.set(last.code, last);
  } else if (last && proj && (val(S, `M${r}`) != null)) {
    last.lines.push(line);
    // Deductions and adjustments typed on the second project's row count for the person.
    last.training += num(S, `V${r}`); last.insurance += num(S, `W${r}`); last.advance += num(S, `X${r}`); last.messDed += num(S, `Y${r}`);
    last.adjPlus += Math.max(0, num(S, `Z${r}`)); last.adjMinus += num(S, `AA${r}`) + Math.max(0, -num(S, `Z${r}`));
  }
}
// Someone whose number differs between the salary sheet and the (newer) list is matched by name.
for (const p of people) {
  if (sheet.has(p.code)) continue;
  const byName = [...sheet.values()].find((s) => s.name.toLowerCase() === p.name.toLowerCase() && !people.some((q) => q.code === s.code));
  if (byName) { console.warn(`${p.code} ${p.name}: salary sheet has ${byName.code}; using the employee list's ${p.code}.`); sheet.set(p.code, byName); }
}

// ---------- the month's calendar ----------
const days = Array.from({ length: DIM }, (_, i) => {
  const d = new Date(Date.UTC(Y, M - 1, i + 1));
  return { date: d.toISOString().slice(0, 10), friday: d.getUTCDay() === 5 };
});
const workDays = days.filter((d) => !d.friday).map((d) => d.date);
const fridays = days.filter((d) => d.friday).map((d) => d.date);

// The app's own mess-day count (src/lib/payroll.ts): days in the month minus working days missed,
// split across projects in proportion to days. A sheet value that differs is saved as typed.
function splitMess(total, ds) {
  const sum = ds.reduce((a, b) => a + b, 0);
  if (!ds.length) return [];
  if (sum <= 0) return ds.map((_, i) => (i === 0 ? total : 0));
  const raw = ds.map((d) => (total * d) / sum), out = raw.map(Math.floor);
  let left = Math.round(total - out.reduce((a, b) => a + b, 0));
  for (const [, i] of raw.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0])) { if (left <= 0) break; out[i]++; left--; }
  return out;
}
/** Mess days in this month that give the same amount as the sheet's Mess / den x n. */
function messDaysFor(mess, den, n) {
  if (den === DIM) return n;
  const want = Math.round((mess / den) * n), d = Math.round(((n * DIM) / den) * 100) / 100;
  for (const x of [d, Math.floor(d * 100) / 100, Math.ceil(d * 100) / 100]) if (Math.round((mess / DIM) * x) === want) return x;
  return d;
}

// ---------- SQL ----------
const q = (s) => (s == null || s === '' ? 'null' : `'${String(s).replace(/'/g, "''")}'`);
/** A text value that may be empty but never null. */
const qs = (s) => `'${String(s ?? '').replace(/'/g, "''")}'`;
const n = (x) => (x == null ? 'null' : String(Math.round(Number(x) * 100) / 100));
const at = (date, min) => `'${date} ${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00+04'`;
const out = [];
const sql = (s) => out.push(s);
const warn = [];

sql(`-- NEC import for ${YM}, made by scripts/nec-import.mjs from:
--   ${listFile}
--   ${sheetFile}
-- Holds salaries and personal details: do not commit or share this file.
begin;

-- 1. Remove the sample and test data.
delete from public.payroll_months;
delete from public.salary_packages;
delete from public.scans;
delete from public.attendance_log;
delete from public.attendance;
delete from public.workers;
delete from public.holidays where name ilike '%test%' or name ilike '%sample%';
delete from public.sites;
delete from public.designations;
delete from public.companies;
delete from auth.users u where u.email ilike '%@local.test'
  and not exists (select 1 from public.profiles p where p.id = u.id and p.role = 'owner');
update public.profiles set sites = '{}' where role = 'supervisor';
do $$ begin
  if exists (select 1 from public.profiles where role = 'owner' and email ilike '%@local.test') then
    raise notice 'The Owner is still a test account (%). Make the real Owner with select public.set_owner(...).',
      (select email from public.profiles where role = 'owner');
  end if;
end $$;

-- 2. Working week Saturday to Thursday, shift from 7:00, and the salary sheet's payroll numbers.
update public.app_settings set rules = rules || '{"shiftStart": 420, "lateAfter": 435, "normalMin": 480, "breakMin": 60,
  "autoBreakAfter": 300, "otBlock": 30, "workDays": [true, true, true, true, true, false, true],
  "payDays": 26, "dailyOtMin": 120, "otRate": 1.25, "holidayDivisor": 260}'::jsonb where id = 1;
`);

sql('-- 3. Companies, designations and sites.');
sql(`insert into public.companies (code, name, sort) values\n${COMPANIES.map(([c, nm], i) => `  (${q(c)}, ${qs(nm)}, ${i + 1})`).join(',\n')};`);
const desig = [...new Set(people.map((p) => p.designation).filter(Boolean))].sort();
sql(`insert into public.designations (name) values\n${desig.map((d) => `  (${q(d)})`).join(',\n')};`);
const usedSites = new Set([...people.map((p) => p.site), ...[...sheet.values()].flatMap((s) => s.lines.map((l) => l.site))].filter(Boolean));
for (const s of usedSites) if (!SITES.some(([nm]) => nm === s)) { SITES.push([s, 'project', '', '']); warn.push(`New site "${s}" added as a project.`); }
sql(`insert into public.sites (name, type, client, city, sort) values\n${SITES.map(([nm, ty, cl, city], i) => `  (${q(nm)}, ${q(ty)}, ${qs(cl)}, ${qs(city)}, ${i + 1})`).join(',\n')};\n`);

sql('-- 4. Employees. Office-project staff are "employees" (reception PIN), the rest are workers (QR card).');
const rows = people.map((p) => {
  const s = sheet.get(p.code);
  if (!p.company) warn.push(`${p.code} ${p.name}: company "${p.rawCompany || '(blank)'}" is not a company; left empty.`);
  const site = p.site ?? s?.lines[0]?.site ?? 'Farloo';
  if (!p.site) warn.push(`${p.code} ${p.name}: no project in the list; home site set to ${site}.`);
  if (!s) warn.push(`${p.code} ${p.name}: not in the salary sheet; no package.`);
  return `  (${q(p.code)}, ${q(p.name)}, ${q(site)}, ${q(p.designation)}, ${q(p.company)}, ${q(s?.section ?? 'site')}, ${q(site === 'Office' ? 'employee' : 'worker')})`;
});
sql(`insert into public.workers (code, name, site_id, designation_id, company_id, pay_section, kind)
select v.code, v.name, s.id, d.id, c.id, v.section, v.kind
from (values
${rows.join(',\n')}
) v(code, name, site, designation, company, section, kind)
join public.sites s on s.name = v.site
left join public.designations d on d.name = v.designation
left join public.companies c on c.code = v.company;
select setval('public.worker_no_seq', greatest(300, (select max(nullif(regexp_replace(code, '\\D', '', 'g'), '')::int) from public.workers where code ~ '^NEC-\\d+$')));
`);

sql(`-- 5. Salary packages, from ${YM}.`);
const pk = [];
for (const p of people) {
  const s = sheet.get(p.code);
  if (!s) continue;
  const note = s.notes.join('; ').slice(0, 300) || null;
  // A WPS amount worked out by a formula belongs to that month, not to the package.
  const wps = s.wpsFormula || s.wps < 0 ? 0 : s.wps;
  if (s.wpsFormula || s.wps < 0) warn.push(`${p.code} ${p.name}: WPS ${s.wps} is worked out by a formula in the sheet; not kept in the package.`);
  pk.push(`  (${q(p.code)}, ${n(s.basic)}, ${n(s.transport)}, ${n(s.housing)}, ${n(s.mess)}, ${s.otInBasic}, ${n(s.contract)}, ${n(wps)}, ${q(note)})`);
}
sql(`insert into public.salary_packages (worker_id, starts, basic, transport, housing, mess, ot_in_basic, contract_salary, wps, note)
select w.id, date '${YM}-01', v.basic, v.transport, v.housing, v.mess, v.ot, v.contract, v.wps, v.note
from (values
${pk.join(',\n')}
) v(code, basic, transport, housing, mess, ot, contract, wps, note)
join public.workers w on w.code = v.code;
`);

// ---------- attendance, made to match the sheet ----------
sql(`-- 6. ${YM} attendance: the sheet's days per project (in order), its extra overtime and
--    Friday hours, and leave where the sheet's remark says so.`);
const att = [], entries = [], overrides = [];
const leaveOf = (remark) => (/ANN?UAL\s*LEAVE|ANL\s*LV/i.test(remark) ? 'annual' : /SICK/i.test(remark) ? 'sick' : null);
for (const p of people) {
  const s = sheet.get(p.code);
  if (!s) continue;
  const lines = s.lines.map((l) => ({ ...l, site: l.site ?? p.site ?? 'Farloo' }));
  // Basic with no built-in overtime: an 8-hour day from 8:00. Otherwise 10 hours from 7:00.
  const start = s.otInBasic ? 420 : 480, dayLen = s.otInBasic ? 11 * 60 : 9 * 60;
  let wd = 0;
  const usedFri = new Set();
  const worked = new Set();
  for (const l of lines) {
    const whole = Math.floor(l.days), mine = workDays.slice(wd, wd + whole);
    wd += whole;
    if (l.days !== whole) warn.push(`${p.code}: half days in the sheet are rounded down in attendance.`);
    // Extra overtime: one more hour on each day until it is used up.
    let extra = l.extra;
    mine.forEach((date, i) => {
      const jitter = (p.code.charCodeAt(p.code.length - 1) * 7 + i * 3) % 11;
      const more = extra > 0 ? Math.min(extra, Math.ceil(l.extra / Math.max(1, mine.length))) : 0;
      extra -= more;
      worked.add(date);
      att.push(`  (${q(p.code)}, '${date}', ${at(date, start + jitter)}, ${at(date, start + jitter + dayLen + Math.round(more * 60))}, ${q(l.site)})`);
    });
    if (extra > 0.001) warn.push(`${p.code}: ${extra} extra overtime hours did not fit.`);
    // Friday hours: up to 10 a Friday, on the Fridays nearest this project's days.
    let h = l.holiday;
    const near = mine.length ? fridays.filter((f) => f >= mine[0] && f <= mine[mine.length - 1]) : [];
    const order = [...near, ...fridays.filter((f) => !near.includes(f))].filter((f) => !usedFri.has(f));
    for (const f of order) {
      if (h <= 0.001) break;
      const take = Math.min(10, h);
      h -= take;
      usedFri.add(f);
      const gross = take <= 5 ? take * 60 : take * 60 + 60; // a break is taken off shifts over 5 hours
      att.push(`  (${q(p.code)}, '${f}', ${at(f, 420)}, ${at(f, 420 + Math.round(gross))}, ${q(l.site)})`);
    }
    if (h > 0.001) warn.push(`${p.code}: ${h} Friday hours did not fit.`);
  }
  // Working days not worked: leave when the remark says so, otherwise absent (no record).
  const leave = leaveOf(s.remark);
  if (leave) for (const date of workDays) if (!worked.has(date)) att.push(`  (${q(p.code)}, '${date}', null, null, ${q(leave)})`);

  // Mess days the app would count, and the sheet's.
  const missed = workDays.filter((d) => !worked.has(d)).length;
  const lineDays = lines.map((l) => Math.floor(l.days));
  const appMess = splitMess(Math.max(0, DIM - missed), lineDays);
  lines.forEach((l, i) => {
    if (l.messN == null) return;
    const sheetMess = messDaysFor(s.mess, l.messDen, l.messN);
    const sheetAmt = Math.round((s.mess / l.messDen) * l.messN), appAmt = Math.round((s.mess / DIM) * appMess[i]);
    const noDays = !lineDays[i] && !worked.size && i === 0;
    if (sheetAmt !== appAmt || (noDays && sheetMess)) overrides.push(`  (${q(p.code)}, ${q(l.site)}, ${n(sheetMess)})`);
  });

  // The month's typed figures.
  let adjPlus = s.adjPlus;
  if (s.netIsTyped) adjPlus = Math.max(0, s.net); // a net salary typed in by hand (no package worked out)
  const e = { ...s, adjPlus };
  const hasAny = e.training || e.insurance || e.advance || e.messDed || e.adjPlus || e.adjMinus || e.paid || e.cash || e.difference || e.remark;
  if (hasAny) {
    entries.push(`  (${q(p.code)}, ${n(e.training)}, ${n(e.insurance)}, ${n(e.advance)}, ${n(e.messDed)}, ${n(e.adjPlus)}, ${n(e.adjMinus)}, ${n(e.paid)}, ${typeof e.cash === 'number' ? n(e.cash) : 'null'}, ${e.difference ? n(e.difference) : 'null'}, ${q(e.remark.slice(0, 120))})`);
  }
}
sql(`insert into public.attendance (worker_id, day, kind, leave_type, check_in, check_out, in_site, out_site, in_src, out_src, note)
select w.id, v.day::date,
       case when v.cin is null then 'leave' else 'work' end,
       case when v.cin is null then v.site_or_leave end,
       v.cin::timestamptz, v.cout::timestamptz,
       case when v.cin is null then null else s.id end, case when v.cin is null then null else s.id end,
       case when v.cin is null then null else 'edit' end, case when v.cin is null then null else 'edit' end,
       'Imported from the ${YM} salary sheet'
from (values
${att.join(',\n')}
) v(code, day, cin, cout, site_or_leave)
join public.workers w on w.code = v.code
left join public.sites s on s.name = v.site_or_leave;
`);

sql(`-- 7. The ${YM} payroll month (draft), its typed figures and mess days.
insert into public.payroll_months (month, note) values (date '${YM}-01', 'Imported from ${sheetFile.replace(/'/g, "''")}');`);
if (entries.length) {
  sql(`insert into public.payroll_entries (month, worker_id, training, insurance, advance, mess_ded, adj_plus, adj_minus, paid, cash, difference, remark)
select date '${YM}-01', w.id, v.training, v.insurance, v.advance, v.mess_ded, v.adj_plus, v.adj_minus, v.paid, v.cash, v.difference, v.remark
from (values
${entries.join(',\n')}
) v(code, training, insurance, advance, mess_ded, adj_plus, adj_minus, paid, cash, difference, remark)
join public.workers w on w.code = v.code;`);
}
if (overrides.length) {
  sql(`insert into public.payroll_line_overrides (month, worker_id, site_id, mess_days)
select date '${YM}-01', w.id, s.id, v.mess
from (values
${overrides.join(',\n')}
) v(code, site, mess)
join public.workers w on w.code = v.code
join public.sites s on s.name = v.site;`);
}
sql('\ncommit;\n');

const file = join(root, 'supabase', 'nec-import.sql');
writeFileSync(file, out.join('\n'));
// The sheet's own figures, for checking the app's calculation (scripts/nec-check.mjs).
mkdirSync(join(root, 'supabase', '.temp'), { recursive: true });
writeFileSync(join(root, 'supabase', '.temp', 'nec-expected.json'), JSON.stringify({
  ym: YM, people: [...people.map((p) => ({ code: p.code, name: p.name, s: sheet.get(p.code) ?? null }))],
}));
console.log(`Wrote supabase/nec-import.sql for ${YM}: ${people.length} people, ${pk.length} packages, ${att.length} attendance days, ${entries.length} typed entries, ${overrides.length} mess-day values.`);
for (const w of warn) console.log('  note: ' + w);
