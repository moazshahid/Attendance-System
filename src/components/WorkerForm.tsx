// Add or edit a worker or office employee (with photo): site, designation, company and the
// block of the salary sheet they are in. New employees can get a reception PIN straight away.
// The salary package is set on the person's page.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { createWorker, setEmployeePin, setWorkerPhoto, updateWorker, type WorkerInput } from '../data/api';
import { db } from '../data/store';
import { t } from '../i18n';
import { isAdmin, sitesListFor } from '../lib/access';
import { PIN_RE, randomPin } from './PinDialog';
import { today } from '../lib/clock';
import { toSquareJpeg } from '../lib/photos';
import type { Worker } from '../lib/types';
import { Icon } from './Icon';
import { useUI } from './Overlay';
import { Field, WorkerPhoto, errText } from './ui';

const TRADES = ['Mason', 'Carpenter', 'Steel fixer', 'Electrician', 'Plumber', 'Welder', 'Painter', 'Tile fixer', 'Scaffolder', 'Helper', 'Driver', 'Operator', 'Foreman', 'Supervisor', 'Engineer', 'Security guard'];
const CODE_RE = /^[A-Z0-9][A-Z0-9-]{0,23}$/;

export function WorkerForm({ w, kind: kindIn, onDone }: { w?: Worker; kind?: 'worker' | 'employee'; onDone: (w: Worker, created: boolean) => void }) {
  const { me } = useAuth();
  const { closeModal, toast } = useUI();
  const kind = w?.kind ?? kindIn ?? 'worker';
  const emp = kind === 'employee';
  const sites = sitesListFor(me, 'workers').filter((s) => s.active || s.id === w?.siteId);
  const headOffice = sites.find((s) => /office/i.test(s.name));
  const [pin, setPin] = useState(() => (emp && !w ? randomPin() : ''));
  const admin = isAdmin(me);
  const [f, setF] = useState<WorkerInput>({
    code: w?.code ?? '', name: w?.name ?? '', siteId: w?.siteId ?? (emp ? headOffice?.id : undefined) ?? sites[0]?.id ?? '', trade: w?.trade ?? '',
    idNumber: w?.idNumber ?? '', phone: w?.phone ?? '', joinedOn: w?.joinedOn ?? (w ? '' : today()), note: w?.note ?? '',
    companyId: w?.companyId ?? '', designationId: w?.designationId ?? '', paySection: w?.paySection ?? (emp ? 'office' : 'site'),
  });
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = <K extends keyof WorkerInput>(k: K, v: WorkerInput[K]) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const trades = [...new Set([...db.workers.map((x) => x.trade).filter(Boolean), ...TRADES])].sort();

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    try {
      const jpeg = await toSquareJpeg(file, 480);
      setPhoto(jpeg);
      setPreview(URL.createObjectURL(jpeg));
    } catch { setErr(t('photo_bad')); }
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    const code = f.code.trim().toUpperCase();
    if (!f.name.trim()) return setErr(t('name_required'));
    if (!f.siteId) return setErr(t('site_required'));
    if (code && !CODE_RE.test(code)) return setErr(t('code_bad'));
    if (!w && emp && pin && !PIN_RE.test(pin)) return setErr(t('err_pin_bad'));
    setErr(''); setBusy(true);
    try {
      const input: WorkerInput = { ...f, kind, code, name: f.name.trim().replace(/\s+/g, ' '), trade: f.trade.trim(), idNumber: f.idNumber.trim(), phone: f.phone.trim() };
      if (!admin) { delete input.companyId; delete input.paySection; }
      let saved = w ? await updateWorker(w.id, input) : await createWorker(input);
      if (!w) {
        // The person is saved; a problem with the PIN is shown but does not undo that.
        try {
          if (emp && pin) await setEmployeePin(saved.id, pin);
        } catch (e) { toast(errText(e), { bad: true }); }
      }
      if (photo) {
        try { saved = await setWorkerPhoto(saved, photo); }
        catch (e) { closeModal(); onDone(saved, !w); toast(t('photo_upload_failed') + ' ' + errText(e), { bad: true }); return; }
      }
      closeModal();
      onDone(saved, !w);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  }

  const prefix = db.settings.codePrefix;
  return (
    <form className="stack" style={{ gap: 14 }} onSubmit={submit} noValidate>
      <h2>{w ? (emp ? t('edit_employee') : t('edit_worker')) : emp ? t('add_employee') : t('add_worker')}</h2>
      <div className="photo-pick">
        {preview ? <img className="wphoto" src={preview} alt="" style={{ width: 84, height: 84 }} /> : w ? <WorkerPhoto w={w} size={84} /> : <span className="wphoto ph-i" style={{ width: 84, height: 84 }} aria-hidden="true"><Icon name="camera" /></span>}
        <div className="stack" style={{ gap: 6 }}>
          <button type="button" className="btn ghost sm" onClick={() => fileRef.current?.click()}><Icon name="camera" />{preview || w?.photoPath ? t('change_photo') : t('add_photo')}</button>
          <small className="muted">{t('photo_hint')}</small>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      </div>
      <Field label={<>{t('full_name')} *</>}><input type="text" value={f.name} onChange={(e) => set('name', e.target.value)} autoComplete="off" maxLength={120} required /></Field>
      <div className="fl">
        <Field label={<>{t('site')} *</>}>
          <select value={f.siteId} onChange={(e) => set('siteId', e.target.value)}>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name}{s.active ? '' : ` (${t('closed')})`}</option>)}
          </select>
        </Field>
        {db.designations.length > 0 ? (
          <Field label={t('designation')}>
            <select value={f.designationId ?? ''} onChange={(e) => set('designationId', e.target.value)}>
              <option value="">{t('designation_other')}</option>
              {db.designations.filter((d) => d.active || d.id === w?.designationId).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
        ) : null}
        {!f.designationId && (
          <Field label={emp ? t('job_title') : t('trade')}>
            <input type="text" list="trade-list" value={f.trade} onChange={(e) => set('trade', e.target.value)} maxLength={60} placeholder={emp ? t('job_title_ph') : t('trade_ph')} />
            <datalist id="trade-list">{trades.map((x) => <option key={x} value={x} />)}</datalist>
          </Field>
        )}
      </div>
      {admin && (
        <div className="fl">
          <Field label={t('company_visa')}>
            <select value={f.companyId ?? ''} onChange={(e) => set('companyId', e.target.value)}>
              <option value="">—</option>
              {db.companies.filter((c) => c.active || c.id === w?.companyId).map((c) => <option key={c.id} value={c.id}>{c.code}{c.name ? ` · ${c.name}` : ''}</option>)}
            </select>
          </Field>
          <Field label={t('pay_section')} hint={t('pay_section_hint')}>
            <select value={f.paySection} onChange={(e) => set('paySection', e.target.value as 'office' | 'site')}>
              <option value="site">{t('pay_section_site')}</option>
              <option value="office">{t('pay_section_office')}</option>
            </select>
          </Field>
        </div>
      )}
      <div className="fl">
        <Field label={t('employee_no')} hint={w ? t('code_change_hint') : t('code_auto_hint', { example: `${prefix}-0001` })}>
          <input type="text" dir="ltr" value={f.code} onChange={(e) => set('code', e.target.value.toUpperCase())} maxLength={24} autoCapitalize="characters" placeholder={w ? '' : t('automatic')} />
        </Field>
        <Field label={t('joined_on')}><input type="date" value={f.joinedOn} onChange={(e) => set('joinedOn', e.target.value)} /></Field>
      </div>
      <div className="fl">
        <Field label={t('id_number')} hint={t('id_number_hint')}><input type="text" dir="ltr" value={f.idNumber} onChange={(e) => set('idNumber', e.target.value)} maxLength={40} /></Field>
        <Field label={t('phone')}><input type="text" inputMode="tel" dir="ltr" value={f.phone} onChange={(e) => set('phone', e.target.value)} maxLength={30} placeholder="+971 5x xxx xxxx" /></Field>
      </div>
      <Field label={t('note')}><textarea value={f.note} onChange={(e) => set('note', e.target.value)} maxLength={500} rows={2} style={{ minHeight: 60 }} /></Field>
      {!w && emp && (
        <Field label={t('pin')} hint={t('pin_hint')}>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input type="text" inputMode="numeric" dir="ltr" autoComplete="off" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} className="pin-input" />
            <button type="button" className="btn ghost sm" onClick={() => setPin(randomPin())}>{t('random')}</button>
          </div>
        </Field>
      )}
      {w && f.siteId !== w.siteId && <div className="note">{t('move_site_note', { site: db.siteMap[f.siteId]?.name ?? '' })}</div>}
      {err && <div className="note bad" role="alert">{err}</div>}
      <div className="row">
        <button className="btn" type="submit" style={{ flex: 1 }} disabled={busy}>{busy ? t('saving') : w ? t('save') : emp ? t('add_employee') : t('add_worker')}</button>
        <button className="btn ghost" type="button" onClick={closeModal} disabled={busy}>{t('cancel')}</button>
      </div>
    </form>
  );
}
