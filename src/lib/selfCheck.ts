// "Run privacy and totals check" on the Access page. Recounts every finished
// month independently and checks each demo role sees only what it should.
import { db } from '../data/store';
import { canApprove, canScan, can, inScope, scope, visibleItems } from './access';
import { badgeToken, parseBadge } from './badges';
import { months, today } from './clock';
import { daysIn, dow, fmtH, pad } from './format';
import { holidayOn, sheet } from './rules';
import type { Employee } from './types';
import { DEFAULT_S } from '../data/store';

function refTotals(emp: Employee, ym: string) {
  const S = db.S, TODAY = today();
  let normal = 0, ot = 0, paid = 0;
  const n = daysIn(ym);
  for (let d = 1; d <= n; d++) {
    const date = ym + '-' + pad(d);
    if (date >= TODAY) break;
    const rec = db.REC.get(emp.id + '|' + date), hol = holidayOn(date, emp.officeId), wd = S.workDays[dow(date)], off = !wd || !!hol;
    if (hol && wd) paid++;
    if (!rec || rec.type !== 'work' || rec.in == null) { if (rec && rec.type === 'leave' && !hol && wd) paid++; continue; }
    if (rec.out == null) { if (!off) paid++; continue; }
    const gross = rec.out - rec.in;
    let br: number;
    if (rec.bs != null && rec.be != null) br = rec.be - rec.bs; else br = gross > S.autoBreakAfter ? S.breakEnd - S.breakStart : 0;
    const net = gross - br;
    let o: number;
    if (off) o = net; else { normal += Math.min(net, S.normalMin); o = Math.max(0, net - S.normalMin); }
    let blocks = Math.floor(o / S.otBlock) * S.otBlock;
    if (blocks > S.otApproveAbove) {
      const it = db.APPROVALS.find((a) => a.type === 'ot' && a.emp === emp.id && a.date === date);
      if (!(it && it.status === 'approved')) blocks = S.otApproveAbove;
    }
    ot += blocks;
    if (!off && !hol) paid += net < S.halfBelow ? 0.5 : 1;
  }
  return { normal, ot, paid };
}

export interface CheckResult { name: string; ok: boolean; detail: string }

export function selfCheck(): CheckResult[] {
  const out: CheckResult[] = [];
  const add = (name: string, ok: unknown, detail = '') => out.push({ name, ok: !!ok, detail });
  const U_ = (email: string) => db.USERS.find((u) => u.email === email);
  const emp = U_('employee@nec.test'), m1 = U_('manager.a@nec.test'), m2 = U_('manager.b@nec.test'), sup = U_('supervisor@nec.test'), vw = U_('viewer@nec.test'), g = U_('gatekeeper@nec.test');
  if (emp && m1 && m2 && sup && vw && g && emp.empId) {
    const se = scope(emp);
    add('Employee sees only their own record', se.length === 1 && se[0].id === emp.empId, se.length + ' record visible');
    add("Employee cannot open another person's profile", !inScope(emp, emp.empId + 1) && !inScope(emp, 1));
    add('Employee has no approvals or reports', visibleItems(emp).length === 0);
    const s1 = scope(m1);
    add('Manager A sees only their offices (' + m1.offices.join(' + ') + ')', s1.every((e) => m1.offices.includes(e.officeId)), s1.length + ' employees');
    const s2 = scope(m2);
    add('Manager B sees only their offices (' + m2.offices.join(' + ') + ')', s2.every((e) => m2.offices.includes(e.officeId)), s2.length + ' employees');
    add('Manager approvals only cover assigned offices', visibleItems(m1).every((it) => m1.offices.includes(db.EMPMAP[it.emp]?.officeId)), visibleItems(m1).length + ' items');
    const ss = scope(sup);
    add('Supervisor sees only own team', ss.every((e) => e.id === sup.empId || e.supId === sup.empId) && ss.length <= 6, ss.length + ' people');
    add('Supervisor cannot approve', !canApprove(sup));
    add('Viewer sees only granted offices', scope(vw).every((e) => vw.offices.includes(e.officeId)));
    add('Viewer cannot see location or export', !can(vw, 'loc', 5) && !can(vw, 'exp', 5));
    const sg = scope(g);
    add('Gatekeeper can scan only their assigned site and cannot approve or export',
      canScan(g) && sg.every((e) => g.offices.includes(e.officeId)) && !canApprove(g) && !can(g, 'exp', 1), sg.length + ' workers on the list');
    add('Viewer and Employee cannot scan badges', !canScan(vw) && !canScan(emp));
  } else {
    add('Demo accounts check skipped (some demo accounts were removed or changed)', true);
  }
  const e5 = db.EMPMAP[5];
  if (e5) {
    const tk = badgeToken(e5);
    add('Badge QR codes verify, and tampered or replaced badges are rejected',
      parseBadge(tk).ok && !parseBadge(tk.slice(0, -1) + (tk.slice(-1) === '0' ? '1' : '0')).ok &&
      (e5.badgeVer > 1 ? !parseBadge(badgeToken(e5, e5.badgeVer - 1)).ok : (parseBadge(badgeToken(e5, 0)) as { reason?: string }).reason === 'revoked') &&
      !parseBadge('hello').ok);
  }
  let bad = 0, cnt = 0;
  const TODAY = today();
  for (const e of db.EMPS) for (const ym of months()) {
    if (ym >= TODAY.slice(0, 7)) continue;
    const a = sheet(e, ym).t, b = refTotals(e, ym);
    cnt++;
    if (a.normal !== b.normal || a.ot !== b.ot || a.paid !== b.paid) bad++;
  }
  add('Monthly totals match an independent recount (' + cnt + ' sheets)', bad === 0, bad + ' mismatches');
  const bashir = db.EMPMAP[1];
  if (bashir && TODAY > '2026-05-31') {
    const b = sheet(bashir, '2026-05').t;
    const eid = db.HOLIDAYS.find((h) => h.name === 'Eid holidays');
    if (JSON.stringify(db.S) === JSON.stringify(DEFAULT_S) && eid && eid.from === '2026-05-26' && eid.to === '2026-05-29')
      add('Bashir Ahmad May 2026 (paper sample): 22 days x (8 normal + 2 OT), 26 paid days', b.normal === 22 * 480 && b.ot === 22 * 120 && b.paid === 26,
        fmtH(b.normal) + ' normal, ' + fmtH(b.ot) + ' OT, ' + b.paid + ' paid');
    else add('Bashir Ahmad May check skipped (rules or holidays were changed)', true);
  }
  let so = 0, se2 = 0;
  for (const e of db.EMPS) so += sheet(e, '2026-05').t.total;
  for (const o of db.OFFICES) for (const e of db.EMPS.filter((x) => x.officeId === o.id)) se2 += sheet(e, '2026-05').t.total;
  add('Office totals add up to employee totals', so === se2);
  return out;
}
