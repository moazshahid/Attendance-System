// Employee sign-in at reception. A laptop or tablet at the front desk shows every office
// employee; each person taps their name, types their PIN and signs in or out.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { Punch, TimeText } from '../components/Punch';
import { useUI } from '../components/Overlay';
import { Empty, Loading, WorkerPhoto, errText } from '../components/ui';
import { employeeSign, loadReception, type BoardRow, type SignResult } from '../data/api';
import { useDb } from '../data/store';
import { t, useLang } from '../i18n';
import { minAt, nowMs, today } from '../lib/clock';
import { fmtDateLong, fmtHM, fmtT } from '../lib/format';

type State = 'in' | 'out' | 'none';
const stateOf = (r: BoardRow): State => (r.inAt && !r.outAt ? 'in' : r.inAt && r.outAt ? 'out' : 'none');

export default function Reception() {
  useDb(); useLang();
  const { openModal } = useUI();
  const [rows, setRows] = useState<BoardRow[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [, tick] = useState(0);

  const refresh = async () => {
    try { setRows(await loadReception()); setErr(''); }
    catch (e) { setErr(errText(e)); }
  };
  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => { if (!document.hidden) void refresh(); }, 30_000);
    const clock = window.setInterval(() => tick((n) => n + 1), 15_000);
    return () => { window.clearInterval(id); window.clearInterval(clock); };
  }, []);

  const ql = q.trim().toLowerCase();
  const list = useMemo(() => (rows ?? []).filter((r) => !ql || r.name.toLowerCase().includes(ql) || r.code.toLowerCase().includes(ql) || r.trade.toLowerCase().includes(ql)), [rows, ql]);
  const nIn = (rows ?? []).filter((r) => stateOf(r) === 'in').length;
  const open = (r: BoardRow) => openModal(<SignDialog r={r} onDone={() => { setQ(''); void refresh(); }} />);

  return (
    <div className="kiosk">
      <div className="kiosk-head">
        <div>
          <h1>{t('reception_title')}</h1>
          <div className="muted">{fmtDateLong(today())} · {t('in_office_n', { n: nIn, of: rows?.length ?? 0 })}</div>
        </div>
        <div className="kiosk-clock" aria-live="off"><TimeText min={minAt(nowMs())} /></div>
      </div>

      <label className="srch kiosk-search"><Icon name="search" /><input type="search" placeholder={t('find_your_name')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('find_your_name')} /></label>
      {err && <div className="note bad" role="alert" style={{ margin: '12px 0' }}>{err}</div>}

      {rows == null ? <Loading /> : list.length === 0 ? (
        <Empty card title={rows.length ? t('nothing_matches') : t('no_employees_title')}>{rows.length ? '' : t('no_employees_reception')}</Empty>
      ) : (
        <div className="kiosk-grid" role="list">
          {list.map((r) => {
            const st = stateOf(r);
            return (
              <button key={r.id} type="button" role="listitem" className={`ktile ${st}`} onClick={() => open(r)}>
                <span className="kt-top"><span dir="ltr">{r.code}</span><span className={`kstate ${st}`}>{st === 'in' ? t('in') : st === 'out' ? t('left') : t('not_in_yet')}</span></span>
                <span className="kt-body">
                  <WorkerPhoto w={{ id: r.id, name: r.name, photoPath: r.photoPath }} size={52} />
                  <span style={{ minWidth: 0 }}><b>{r.name}</b><small>{r.trade || r.code}</small></span>
                </span>
                <span className="kt-punch">
                  <span>{t('in')}<Punch stamp={false} className={r.inAt ? '' : 'none'}>{r.inAt ? <TimeText min={minAt(r.inAt)} /> : '--:--'}</Punch></span>
                  <span>{t('out')}<Punch stamp={false} className={r.outAt ? '' : 'none'}>{r.outAt ? <TimeText min={minAt(r.outAt)} /> : '--:--'}</Punch></span>
                </span>
              </button>
            );
          })}
        </div>
      )}
      <p className="small muted" style={{ marginTop: 16, textAlign: 'center' }}>{t('reception_help')}</p>
    </div>
  );
}

function SignDialog({ r, onDone }: { r: BoardRow; onDone: () => void }) {
  const { closeModal } = useUI();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [res, setRes] = useState<Extract<SignResult, { ok: true }> | null>(null);
  const st = stateOf(r);
  const inputRef = useRef<HTMLInputElement>(null);
  // A wrong PIN shakes the box (the message under it says what to do).
  useEffect(() => {
    const el = inputRef.current;
    if (!err || !el) return;
    el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
  }, [err]);

  useEffect(() => { inputRef.current?.focus(); }, []);
  // Close by itself a few seconds after signing, ready for the next person.
  useEffect(() => {
    if (!res) return;
    const id = window.setTimeout(() => { closeModal(); onDone(); }, 3500);
    return () => window.clearTimeout(id);
  }, [res]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(p = pin) {
    if (busy) return;
    if (!r.hasPin) return setErr(t('err_pin_not_set'));
    if (p.length < 4) return setErr(t('enter_pin'));
    setBusy(true); setErr('');
    try {
      const x = await employeeSign(r.id, p);
      if (x.ok) setRes(x);
      else { setPin(''); setErr(x.error === 'pin_locked' ? t('err_pin_locked') : t('pin_wrong_left', { n: x.left })); }
    } catch (e) { setPin(''); setErr(errText(e)); }
    finally { setBusy(false); }
  }
  const press = (d: string) => {
    setErr('');
    if (d === 'del') return setPin((x) => x.slice(0, -1));
    setPin((x) => (x.length >= 6 ? x : x + d));
  };

  if (res) {
    const isIn = res.action === 'in' || res.action === 'back_in';
    const dup = res.action === 'duplicate';
    const worked = res.inAt && res.outAt ? Math.round((new Date(res.outAt).getTime() - new Date(res.inAt).getTime()) / 60000) : 0;
    return (
      <div className="ksign-done" role="status">
        <h2>{dup ? t('already_signed', { name: r.name.split(' ')[0] }) : isIn ? t('welcome_name', { name: r.name.split(' ')[0] }) : t('goodbye_name', { name: r.name.split(' ')[0] })}</h2>
        <div className={`ksign-card ${dup ? 'neu' : isIn ? 'ok' : 'info'}`} data-punch-card>
          <div className="kt-top"><span dir="ltr">{r.code}</span><span>{isIn ? t('in') : t('out')}</span></div>
          <Punch min={minAt(res.at)} />
        </div>
        <p className="muted">{dup ? t('dup_sign_note') : isIn ? t('signed_in_at') : worked ? t('signed_out_worked', { time: fmtHM(worked) }) : t('signed_out_at')}</p>
        <button className="btn" onClick={() => { closeModal(); onDone(); }}>{t('done')}</button>
      </div>
    );
  }

  return (
    <form className="ksign" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <WorkerPhoto w={{ id: r.id, name: r.name, photoPath: r.photoPath }} size={56} />
        <div style={{ minWidth: 0 }}>
          <h2>{r.name}</h2>
          <div className="small muted">{st === 'in' ? t('in_since', { time: fmtT(minAt(r.inAt!)) }) : st === 'out' ? t('left_at', { time: fmtT(minAt(r.outAt!)) }) : t('not_in_yet')}</div>
        </div>
      </div>
      <label className="f"><span>{t('enter_pin')}</span>
        <input ref={inputRef} className="pin-input big" type="password" inputMode="numeric" autoComplete="off" dir="ltr" maxLength={6}
          value={pin} onChange={(e) => { setErr(''); setPin(e.target.value.replace(/\D/g, '').slice(0, 6)); }} aria-label={t('enter_pin')} />
      </label>
      <div className="pinpad" dir="ltr" aria-hidden="true">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'].map((d) => d === 'ok'
          ? <button key={d} type="submit" tabIndex={-1} className="pk ok" disabled={busy || pin.length < 4}><Icon name="check" /></button>
          : <button key={d} type="button" tabIndex={-1} className={`pk ${d === 'del' ? 'del' : ''}`} onClick={() => press(d)}>{d === 'del' ? <Icon name="del" /> : d}</button>)}
      </div>
      {err && <div className="note bad" role="alert">{err}</div>}
      <div className="row">
        <button className={`btn big-act ${st === 'in' ? 'out' : ''}`} type="submit" style={{ flex: 1 }} disabled={busy || pin.length < 4}>
          {busy ? t('working') : st === 'in' ? t('sign_out_btn') : t('sign_in_btn')}
        </button>
        <button className="btn ghost" type="button" onClick={closeModal} disabled={busy}>{t('cancel')}</button>
      </div>
    </form>
  );
}
