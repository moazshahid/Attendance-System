// One worker or office employee: details, card or PIN, pay (Owner and admins), and the
// month's attendance with corrections and their history. Supervisors use it to fix a missed day.
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { Icon } from '../components/Icon';
import { Confirm, useUI } from '../components/Overlay';
import { WorkerForm } from '../components/WorkerForm';
import { PinDialog } from '../components/PinDialog';
import { Denied, Empty, Loading, MonthPicker, OptionChip, PageHead, Pill, StatCard, StatusBadge, WorkerPhoto, errText, siteName, Field } from '../components/ui';
import { deleteWorker, editDay, fetchScans, loadWorkerMonth, reissueCard, updateWorker } from '../data/api';
import { db, useDb } from '../data/store';
import { t, useLang, type TKey } from '../i18n';
import { canOnWorker, has, isAdmin } from '../lib/access';
import { aed, packageFor } from '../lib/payroll';
import { PackageDialog } from '../components/PackageDialog';
import { atDayMin, minAt, minOfDay, nowMs, thisMonth, today } from '../lib/clock';
import { downloadCSV, downloadWorkbook, fileSafe, type Cell } from '../lib/exports';
import { fmtDate, fmtDateLong, fmtHM, fmtT, fromMin, toMin, ago, monthName } from '../lib/format';
import { LEAVE_TYPES, calcDay, sheet } from '../lib/rules';
import { dayHeader, dayRow, hrs, leaveText } from '../lib/sheetRows';
import type { DayCalc, LogEntry, ScanRow, Worker } from '../lib/types';

export default function WorkerPage() {
  useDb(); useLang();
  const { id } = useParams();
  const { me } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const st = loc.state as { day?: string; ym?: string } | null;
  const focusDay = st?.day ?? null;
  const w = db.workerMap[Number(id)];
  const [ym, setYm] = useState(focusDay?.slice(0, 7) ?? st?.ym ?? thisMonth());
  const [logs, setLogs] = useState<LogEntry[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(true);
  const { openModal, closeModal, toast } = useUI();

  const reload = async () => {
    if (!w) return;
    setBusy(true);
    try { setLogs(await loadWorkerMonth(w.id, ym)); setErr(''); }
    catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  };
  useEffect(() => { void reload(); }, [w?.id, ym]); // eslint-disable-line react-hooks/exhaustive-deps
  // Opened from "missing check-out": open that day straight away.
  useEffect(() => {
    if (w && focusDay && !busy && canOnWorker(me, 'edit', w)) { openEdit(calcDay(w, focusDay)); nav('.', { replace: true, state: null }); }
  }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!w) return <><PageHead title={t('worker')} back={<BackLink to={isAdmin(me) ? '/workers' : '/sites'} />} /><Empty card title={t('worker_not_found')}>{t('worker_not_found_body')}</Empty></>;
  if (!canOnWorker(me, 'view', w)) return <Denied />;

  const canEdit = canOnWorker(me, 'edit', w);
  const canManage = canOnWorker(me, 'workers', w);
  const canExport = has(me, 'export');
  const emp = w.kind === 'employee';
  const admin = isAdmin(me);
  const back = emp ? '/employees' : admin ? '/workers' : '/sites';
  const sh = sheet(w, ym);
  const x = sh.t;
  const T = today();

  function openEdit(c: DayCalc) {
    if (!canEdit || c.date > T) return;
    openModal(<DayEditor w={w!} c={c} onSaved={() => { closeModal(); toast(t('day_saved')); void reload(); }} />);
  }
  const edit = () => openModal(<WorkerForm w={w} onDone={() => toast(t('saved'))} />);
  const replaceCard = () => openModal(
    <Confirm bad title={t('replace_card_title')} label={t('replace_card')} text={t('replace_card_body', { name: w.name })}
      onYes={async () => {
        try { await reissueCard(w.id); closeModal(); toast(t('card_replaced'), { action: { label: t('print_card'), fn: () => nav(`/cards?ids=${w.id}`) } }); }
        catch (e) { toast(errText(e), { bad: true }); }
      }} />,
  );
  const setLeft = (left: boolean) => openModal(
    <Confirm bad={left} title={left ? t('mark_left_title') : t('rehire_title')} label={left ? t('mark_left') : t('rehire')}
      text={left ? t('mark_left_body', { name: w.name }) : t('rehire_body', { name: w.name })}
      onYes={async () => {
        try { await updateWorker(w.id, { status: left ? 'left' : 'active' }); closeModal(); toast(t('saved')); }
        catch (e) { toast(errText(e), { bad: true }); }
      }} />,
  );
  const remove = () => openModal(
    <Confirm bad title={t('delete_worker_title')} label={t('delete_forever')} text={t('delete_worker_body', { name: w.name })}
      onYes={async () => {
        try { await deleteWorker(w.id); closeModal(); toast(t('worker_deleted')); nav(back, { replace: true }); }
        catch (e) { toast(errText(e), { bad: true }); }
      }} />,
  );

  function exportMonth(kind: 'xlsx' | 'csv') {
    const head: Cell[][] = [[`${w!.name} (${w!.code})`], [`${t('site')}: ${siteName(w!.siteId, db.siteMap)}`, `${t('month')}: ${ym}`], []];
    const rows: Cell[][] = [dayHeader(), ...sh.days.filter((d) => d.status !== 'future').map(dayRow)];
    const tot: Cell[][] = [[], [t('totals')],
      [t('days_present'), x.present], [t('days_late'), x.late], [t('days_half'), x.half], [t('days_absent'), x.absent], [t('days_leave'), x.leave],
      [t('days_holiday'), x.holiday], [t('days_missing'), x.missing], [t('paid_days'), x.paid], [t('normal_h'), hrs(x.normal)],
      [t('overtime_h'), hrs(x.ot)], [t('total_h'), hrs(x.total)]];
    const name = `${fileSafe(w!.code)}-${ym}`;
    if (kind === 'csv') downloadCSV(`${name}.csv`, [...head, ...rows, ...tot]);
    else void downloadWorkbook(`${name}.xlsx`, [{ name: ym, rows: [...head, ...rows, ...tot] }]);
  }

  return (
    <>
      <PageHead back={<BackLink to={back} />} title={w.name} sub={<span dir="ltr" className="num">{w.code}</span>}>
        {canManage && emp && w.status === 'active' && <button className="btn ghost sm" onClick={() => openModal(<PinDialog w={w} />)}><Icon name="key" />{db.pins.has(w.id) ? t('change_pin') : t('set_pin')}</button>}
        {canManage && !emp && w.status === 'active' && <Link className="btn ghost sm" to={`/cards?ids=${w.id}`}><Icon name="print" />{t('print_card')}</Link>}
        {canManage && <button className="btn sm" onClick={edit}><Icon name="edit" />{t('edit')}</button>}
      </PageHead>

      <div className="wp-grid">
        <div className="card wp-card">
          <div className="wp-top">
            <WorkerPhoto w={w} size={96} />
            <div style={{ minWidth: 0 }}>
              <div className="wp-name">{w.name}</div>
              <div className="muted small">{[w.trade, siteName(w.siteId, db.siteMap)].filter(Boolean).join(' · ')}</div>
              <div style={{ marginTop: 8 }}>{w.status === 'active' ? <Pill tone="ok" icon="✓">{t('active')}</Pill> : <Pill tone="neu" icon="–">{t('left_on_date', { date: w.leftOn ? fmtDate(w.leftOn) : '' })}</Pill>}</div>
            </div>
          </div>
          <dl className="kv">
            <dt>{t('employee_no')}</dt><dd dir="ltr" className="num">{w.code}</dd>
            <dt>{t('phone')}</dt><dd dir="ltr">{w.phone ? <a href={`tel:${w.phone.replace(/\s/g, '')}`}>{w.phone}</a> : '—'}</dd>
            <dt>{t('id_number')}</dt><dd dir="ltr">{w.idNumber || '—'}</dd>
            <dt>{t('joined_on')}</dt><dd>{w.joinedOn ? fmtDate(w.joinedOn) : '—'}</dd>
            {w.note && <><dt>{t('note')}</dt><dd>{w.note}</dd></>}
          </dl>
          {canManage && (
            <div className="wp-actions">
              {w.status === 'active' && !emp && <button className="btn ghost sm" onClick={replaceCard}><Icon name="card" />{t('replace_card')}</button>}
              {w.status === 'active'
                ? <button className="btn soft-bad sm" onClick={() => setLeft(true)}>{t('mark_left')}</button>
                : <button className="btn ghost sm" onClick={() => setLeft(false)}>{t('rehire')}</button>}
              {isAdmin(me) && <button className="btn soft-bad sm" onClick={remove}><Icon name="trash" />{t('delete')}</button>}
            </div>
          )}
          {admin && <PackageBox w={w} ym={ym} />}
        </div>

        <div className="stack" style={{ gap: 14, minWidth: 0 }}>
          <div className="row between">
            <MonthPicker value={ym} onChange={setYm} />
            {canExport && <div className="row" style={{ gap: 8 }}>
              <button className="btn ghost sm" onClick={() => exportMonth('xlsx')}><Icon name="download" />Excel</button>
              <button className="btn ghost sm" onClick={() => exportMonth('csv')}>CSV</button>
            </div>}
          </div>
          <div className="sgrid compact">
            <StatCard label={t('days_present')} n={x.present} icon="check" tone="ok" sub={t('of_workdays', { n: x.workDays })} />
            <StatCard label={t('days_absent')} n={x.absent} icon="cross" tone="bad" sub={x.missing ? t('n_missing_out', { n: x.missing }) : t('days_late_n', { n: x.late })} />
            <StatCard label={t('normal_hours')} n={fmtHM(x.normal)} icon="clock" sub={t('paid_days_n', { n: x.paid })} />
            <StatCard label={t('overtime')} n={fmtHM(x.ot)} icon="rep" tone="warn" sub={x.leave ? t('days_leave_n', { n: x.leave }) : t('days_half_n', { n: x.half })} />
          </div>
          {err && <div className="note bad" role="alert">{err}</div>}
          {canEdit && <p className="small muted">{t('click_day_to_fix')}</p>}
          <div className="table-wrap">
            {busy && !logs ? <Loading /> : (
              <table className="sheet wsheet">
                <thead><tr><th>{t('date')}</th><th>{t('status')}</th><th>{t('in')}</th><th>{t('out')}</th><th className="hide-m">{t('break')}</th><th>{t('worked')}</th><th>{t('overtime')}</th><th className="hide-m rem">{t('note')}</th></tr></thead>
                <tbody>
                  {sh.days.filter((c) => c.date <= T).reverse().map((c) => {
                    const r = c.rec;
                    const flags: string[] = [];
                    if (r?.edited) flags.push(t('edited'));
                    if (r?.inSrc === 'number' || r?.outSrc === 'number') flags.push(t('typed'));
                    if (r?.inSrc === 'offline' || r?.outSrc === 'offline') flags.push(t('offline_scan'));
                    if (r?.inSite && r.inSite !== w.siteId) flags.push(siteName(r.inSite, db.siteMap));
                    return (
                      <tr key={c.date} className={`${canEdit ? 'clickable' : ''} ${c.kind === 'off' ? 'sun' : c.kind === 'holiday' ? 'hol' : ''} ${focusDay === c.date ? 'focus' : ''}`}
                        onClick={() => openEdit(c)} tabIndex={canEdit ? 0 : undefined} onKeyDown={(e) => { if (e.key === 'Enter') openEdit(c); }}>
                        <td>{fmtDate(c.date)}</td>
                        <td><StatusBadge st={c.status} /></td>
                        <td className="num">{fmtT(c.inMin)}</td>
                        <td className="num">{c.onsite ? '—' : fmtT(c.outMin)}</td>
                        <td className="num hide-m">{c.breakMin ? fmtHM(c.breakMin) : '–'}</td>
                        <td className="num">{c.netMin ? fmtHM(c.netMin) : '–'}</td>
                        <td className="num">{c.otMin ? fmtHM(c.otMin) : '–'}</td>
                        <td className="rem hide-m">
                          {r?.kind === 'leave' && <span className="chip">{leaveText(r.leave)}</span>}
                          {c.holiday && <span className="chip">{c.holiday.name}</span>}
                          {flags.map((f) => <span key={f} className="chip">{f}</span>)}
                          {r?.note && <span className="small muted">{r.note}</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          <div className="card">
            <div className="card-h"><h3><Icon name="history" className="ico-inline" /> {t('changes_this_month')}</h3></div>
            {!logs || logs.length === 0 ? <p className="small muted">{t('no_changes')}</p> : (
              <div className="hist-list">
                {logs.slice().reverse().map((l) => (
                  <div key={l.id} className="hist-r">
                    <div><b>{fmtDate(l.d)}</b> · <span className="muted">{summary(l.before, l.d)}</span> → <span>{summary(l.after, l.d)}</span></div>
                    <div className="small muted">{t('by_on', { name: l.byName ?? '—', when: ago(l.at, nowMs()) })} · “{l.reason}”</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function BackLink({ to }: { to: string }) {
  const label = to === '/employees' ? t('nav_employees') : to === '/sites' ? t('nav_sites') : t('nav_workers');
  return <Link className="backlink" to={to}><Icon name="back" className="flip-i" />{label}</Link>;
}

/** The salary package that applies to the month shown (Owner and admins). */
function PackageBox({ w, ym }: { w: Worker; ym: string }) {
  const { openModal } = useUI();
  const p = packageFor(w.id, ym);
  return (
    <div className="paybox">
      <div className="row between">
        <b>{t('pk_title')}</b>
        <button className="btn ghost sm" onClick={() => openModal(<PackageDialog w={w} starts={ym} />)}><Icon name="edit" />{p ? t('pk_change') : t('pk_add')}</button>
      </div>
      {p ? (
        <dl className="kv">
          <dt>{t('pk_basic')}</dt><dd className="num">{aed(p.basic)}</dd>
          <dt>{t('pk_transport')}</dt><dd className="num">{aed(p.transport)}</dd>
          <dt>{t('pk_housing')}</dt><dd className="num">{aed(p.housing)}</dd>
          <dt>{t('pk_mess')}</dt><dd className="num">{aed(p.mess)}</dd>
          <dt><b>{t('ps_package_gross')}</b></dt><dd className="num"><b>{t('currency')} {aed(p.basic + p.transport + p.housing + p.mess)}</b></dd>
          <dt>{t('pk_contract')}</dt><dd className="num">{p.contractSalary ? aed(p.contractSalary) : '—'}</dd>
          <dt>{t('pk_wps')}</dt><dd className="num">{p.wps ? aed(p.wps) : '—'}</dd>
        </dl>
      ) : <p className="small muted" style={{ margin: 0 }}>{t('pk_none', { month: monthName(ym) })}</p>}
      {p && <small className="muted">{t('pk_from', { month: monthName(p.starts) })}{p.note ? ` · ${p.note}` : ''}</small>}
    </div>
  );
}

/** "Worked 7:02 AM – 5:10 PM" / "Leave (sick)" / "Absent" / "Nothing" for a history entry. */
function summary(rec: Record<string, unknown> | null, day: string): string {
  if (!rec) return t('nothing_recorded');
  const kind = rec.kind as string;
  if (kind === 'leave') return `${t('st_leave')}${rec.leave_type ? ` (${leaveText(rec.leave_type as string)})` : ''}`;
  if (kind === 'absent') return t('st_absent');
  const i = rec.check_in ? fmtT(minOfDay(rec.check_in as string, day)) : '—';
  const o = rec.check_out ? fmtT(minOfDay(rec.check_out as string, day)) : '—';
  return `${i} – ${o}`;
}

// ---------- fixing one day ----------
function DayEditor({ w, c, onSaved }: { w: Worker; c: DayCalc; onSaved: () => void }) {
  const { closeModal } = useUI();
  const r = c.rec;
  const [kind, setKind] = useState<'work' | 'leave' | 'absent' | 'clear'>(r?.kind ?? 'work');
  const [tin, setIn] = useState(fromMin(r?.in ?? (r ? null : db.settings.rules.shiftStart)));
  const [tout, setOut] = useState(fromMin(r?.out ?? null));
  const [leave, setLeave] = useState(r?.leave ?? 'sick');
  const [note, setNote] = useState(r?.note ?? '');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [scans, setScans] = useState<ScanRow[] | null>(null);

  useEffect(() => {
    fetchScans({ from: atDayMin(c.date, 0), to: atDayMin(c.date, 2 * 1440), workerId: w.id })
      .then((s) => setScans(s)).catch(() => setScans([]));
  }, [w.id, c.date]);

  const inMin = toMin(tin), outRaw = toMin(tout);
  // A check-out earlier than the check-in is the next morning (night shift).
  const outMin = outRaw == null || inMin == null ? outRaw : outRaw <= inMin ? outRaw + 1440 : outRaw;
  const nextDay = outMin != null && outMin >= 1440;

  async function save(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    if (kind === 'work') {
      if (inMin == null) return setErr(t('err_check_in_required'));
      if (outMin != null && outMin - inMin > 24 * 60) return setErr(t('err_bad_times'));
      const now = nowMs();
      if (new Date(atDayMin(c.date, inMin)).getTime() > now || (outMin != null && new Date(atDayMin(c.date, outMin)).getTime() > now)) return setErr(t('err_future_time'));
    }
    if (reason.trim().length < 3) return setErr(t('err_reason_required'));
    setErr(''); setBusy(true);
    try {
      await editDay(w, c.date, { kind, inMin, outMin, leave: kind === 'leave' ? leave : null, note: note.trim(), reason: reason.trim() });
      onSaved();
    } catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  }

  const kinds: ['work' | 'leave' | 'absent' | 'clear', TKey][] = [['work', 'kind_work'], ['leave', 'kind_leave'], ['absent', 'kind_absent']];
  if (r) kinds.push(['clear', 'kind_clear']);
  return (
    <form className="stack" style={{ gap: 14 }} onSubmit={save} noValidate>
      <div>
        <h2>{fmtDateLong(c.date)}</h2>
        <div className="small muted">{w.name} · {w.code} · <StatusBadge st={c.status} /></div>
      </div>
      <div className="row" role="radiogroup" aria-label={t('what_happened')}>
        {kinds.map(([k, l]) => <OptionChip key={k} type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)}>{t(l)}</OptionChip>)}
      </div>
      {kind === 'work' && (
        <div className="fl">
          <Field label={t('check_in')}><input type="time" value={tin} onChange={(e) => setIn(e.target.value)} required /></Field>
          <Field label={t('check_out')} hint={nextDay ? t('next_day') : t('leave_empty_if_on_site')}><input type="time" value={tout} onChange={(e) => setOut(e.target.value)} /></Field>
        </div>
      )}
      {kind === 'leave' && (
        <Field label={t('leave_type')}>
          <select value={leave} onChange={(e) => setLeave(e.target.value)}>{LEAVE_TYPES.map((k) => <option key={k} value={k}>{leaveText(k)}</option>)}</select>
        </Field>
      )}
      {kind === 'clear' && <div className="note warn">{t('clear_day_note')}</div>}
      {kind !== 'clear' && <Field label={t('note_optional')}><input type="text" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} /></Field>}
      <Field label={<>{t('reason_for_change')} *</>} hint={t('reason_hint')}><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} required /></Field>

      <details className="more">
        <summary>{t('scans_this_day')} {scans ? `(${scans.length})` : ''}</summary>
        {scans == null ? <Loading /> : scans.length === 0 ? <p className="small muted" style={{ marginTop: 8 }}>{t('no_scans_day')}</p> : (
          <div className="slist" style={{ marginTop: 8 }}>
            {scans.map((s) => (
              <div key={s.id} className="sl-r">
                <span className="num">{fmtT(minAt(s.at))}{minOfDay(s.at, c.date) >= 1440 ? ` (${t('next_day_short')})` : ''}</span>
                <span className="badge neu">{t(('act_' + s.action) as TKey)}</span>
                <span className="grow small muted">{siteName(s.siteId, db.siteMap)}{s.byName ? ` · ${s.byName}` : ''}{s.method === 'number' ? ` · ${t('typed')}` : ''}{s.offline ? ` · ${t('offline_scan')}` : ''}</span>
              </div>
            ))}
          </div>
        )}
      </details>

      {err && <div className="note bad" role="alert">{err}</div>}
      <div className="row">
        <button className="btn" type="submit" style={{ flex: 1 }} disabled={busy}>{busy ? t('saving') : t('save_change')}</button>
        <button className="btn ghost" type="button" onClick={closeModal} disabled={busy}>{t('cancel')}</button>
      </div>
    </form>
  );
}
