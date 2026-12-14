// Set or change an employee's reception PIN (Owner and admins).
import { useState, type FormEvent } from 'react';
import { setEmployeePin } from '../data/api';
import { db } from '../data/store';
import { t } from '../i18n';
import type { Worker } from '../lib/types';
import { useUI } from './Overlay';
import { Field, errText } from './ui';

export const PIN_RE = /^\d{4,6}$/;
export const randomPin = () => String(1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000));

export function PinDialog({ w }: { w: Worker }) {
  const { closeModal, toast } = useUI();
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const had = db.pins.has(w.id);

  async function save(ev: FormEvent) {
    ev.preventDefault();
    if (!PIN_RE.test(pin)) return setErr(t('err_pin_bad'));
    setErr(''); setBusy(true);
    try { await setEmployeePin(w.id, pin); closeModal(); toast(t('pin_saved', { name: w.name, pin })); }
    catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  }
  return (
    <form className="stack" style={{ gap: 14 }} onSubmit={save} noValidate>
      <div><h2>{had ? t('change_pin') : t('set_pin')}</h2><p className="small muted">{w.name} · {w.code}</p></div>
      <Field label={t('pin')} hint={t('pin_hint')}>
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <input type="text" inputMode="numeric" dir="ltr" autoComplete="off" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} autoFocus className="pin-input" />
          <button type="button" className="btn ghost sm" onClick={() => setPin(randomPin())}>{t('random')}</button>
        </div>
      </Field>
      <p className="small muted">{t('pin_tell_hint')}</p>
      {err && <div className="note bad" role="alert">{err}</div>}
      <div className="row">
        <button className="btn" type="submit" style={{ flex: 1 }} disabled={busy}>{busy ? t('saving') : t('save')}</button>
        <button className="btn ghost" type="button" onClick={closeModal} disabled={busy}>{t('cancel')}</button>
      </div>
    </form>
  );
}
