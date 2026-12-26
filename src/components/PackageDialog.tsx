// A person's salary package from a start month: Basic, Transport, Housing and Mess, the
// labour-contract salary and the WPS amount. A raise is a new package from the month it starts,
// so earlier months keep the package they were paid on.
import { useState, type FormEvent } from 'react';
import { deletePackage, savePackage } from '../data/api';
import { db, useDb } from '../data/store';
import { t } from '../i18n';
import { thisMonth } from '../lib/clock';
import { monthName } from '../lib/format';
import { aed, packageFor } from '../lib/payroll';
import type { Package, Worker } from '../lib/types';
import { Icon } from './Icon';
import { useUI } from './Overlay';
import { Field, Switch, errText } from './ui';

const FIELDS = [['basic', 'pk_basic'], ['transport', 'pk_transport'], ['housing', 'pk_housing'], ['mess', 'pk_mess'], ['contractSalary', 'pk_contract'], ['wps', 'pk_wps']] as const;
type F = (typeof FIELDS)[number][0];

export function PackageDialog({ w, starts, onDone }: { w: Worker; starts?: string; onDone?: () => void }) {
  useDb();
  const { closeModal, toast } = useUI();
  const month = starts ?? thisMonth();
  const cur = packageFor(w.id, month);
  const [from, setFrom] = useState(month);
  const [v, setV] = useState<Record<F, string>>(() => Object.fromEntries(FIELDS.map(([k]) => [k, cur && cur[k] ? String(cur[k]) : ''])) as Record<F, string>);
  const [otInBasic, setOtInBasic] = useState(cur?.otInBasic ?? true);
  const [note, setNote] = useState(cur?.note ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const history = (db.packages[w.id] ?? []).slice().reverse();
  const nums = Object.fromEntries(FIELDS.map(([k]) => [k, v[k].trim() === '' ? 0 : Number(v[k].replace(',', '.'))])) as Record<F, number>;
  const gross = nums.basic + nums.transport + nums.housing + nums.mess;
  const done = () => { if (onDone) onDone(); else closeModal(); };

  async function save(ev: FormEvent) {
    ev.preventDefault();
    if (!/^\d{4}-\d{2}$/.test(from)) return setErr(t('pk_bad_month'));
    if (Object.values(nums).some((n) => !isFinite(n) || n < 0 || n > 1000000)) return setErr(t('pay_bad_number'));
    setErr(''); setBusy(true);
    try {
      await savePackage(w.id, { starts: from, ...nums, otInBasic, note: note.trim() || null });
      toast(t('pk_saved', { month: monthName(from) }));
      done();
    } catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  }
  async function remove(p: Package) {
    try { await deletePackage(p); toast(t('pk_deleted')); } catch (e) { toast(errText(e), { bad: true }); }
  }

  return (
    <form className="stack" style={{ gap: 14 }} onSubmit={save} noValidate>
      <div>
        <h2>{t('pk_title')} · {w.name}</h2>
        <p className="small muted" style={{ marginTop: 6 }}>{t('pk_sub')}</p>
      </div>
      <Field label={t('pk_starts')} hint={t('pk_starts_hint')}>
        <input type="month" value={from} onChange={(e) => setFrom(e.target.value)} dir="ltr" />
      </Field>
      <div className="pe-grid">
        {FIELDS.map(([k, label]) => (
          <Field key={k} label={t(label)}>
            <input type="text" inputMode="decimal" dir="ltr" value={v[k]} placeholder="0" onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value.replace(/[^\d.,]/g, '') }))} />
          </Field>
        ))}
      </div>
      <p className="small" style={{ margin: 0 }}>{t('ps_package_gross')}: <b className="num">{t('currency')} {aed(gross || 0)}</b></p>
      <Switch checked={otInBasic} onChange={setOtInBasic} label={t('pk_ot_in_basic', { ot: db.settings.rules.dailyOtMin / 60 })} />
      <Field label={t('note')}><input type="text" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={t('pk_note_ph')} /></Field>
      {err && <div className="note bad" role="alert">{err}</div>}
      <div className="row">
        <button className="btn" type="submit" style={{ flex: 1 }} disabled={busy}>{busy ? t('saving') : t('save')}</button>
        <button className="btn ghost" type="button" onClick={done} disabled={busy}>{t('cancel')}</button>
      </div>
      {history.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <b className="small">{t('pk_history')}</b>
          <ul className="pk-hist">
            {history.map((p) => (
              <li key={p.id}>
                <span><b>{monthName(p.starts)}</b> <small className="muted">{t('ps_package_gross')} {aed(p.basic + p.transport + p.housing + p.mess)}{p.note ? ` · ${p.note}` : ''}</small></span>
                <button type="button" className="btn ghost sm" onClick={() => void remove(p)} aria-label={t('delete')}><Icon name="trash" /></button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}
