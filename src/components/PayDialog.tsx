// One person's month on the salary sheet: their package, a line per project (days, mess days,
// extra and holiday overtime from attendance, each of which can be typed over), and the figures
// the accounts team types in. The amounts update as you type, with the sheet's rounding.
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { savePayInput } from '../data/api';
import { db, useDb } from '../data/store';
import { t } from '../i18n';
import { monthName } from '../lib/format';
import { EMPTY_ENTRY, aed, packageFor, payRow, type PayRow } from '../lib/payroll';
import type { LineOverride, PayEntry } from '../lib/types';
import { Icon } from './Icon';
import { useUI } from './Overlay';
import { PackageDialog } from './PackageDialog';
import { Field, errText } from './ui';

type Num = string; // what is in an input box: '' = not typed
const toNum = (s: Num): number | null => (s.trim() === '' ? null : Number(s.replace(',', '.')));
const toBox = (n: number | null | undefined): Num => (n == null ? '' : String(n));
const clean = (v: string) => v.replace(/[^\d.,-]/g, '');

const MONEY: [keyof PayEntry, string][] = [
  ['training', 'pe_training'], ['insurance', 'pe_insurance'], ['advance', 'pe_advance'], ['messDed', 'pe_mess_ded'],
  ['adjPlus', 'pe_adj_plus'], ['adjMinus', 'pe_adj_minus'], ['paid', 'pe_paid'],
];

export function PayDialog({ ym, row, locked }: { ym: string; row: PayRow; locked: boolean }) {
  useDb();
  const { closeModal, openModal, toast } = useUI();
  const w = db.workerMap[row.w];
  const pm = db.payMonths.get(ym);
  const others = (pm?.overrides ?? []).filter((o) => o.w !== row.w);
  const mine = (pm?.overrides ?? []).filter((o) => o.w === row.w);
  const entry = pm?.entries[row.w] ?? EMPTY_ENTRY(row.w);

  // Typed values, as text in the boxes.
  const [e, setE] = useState<Record<string, Num>>(() => Object.fromEntries([
    ...MONEY.map(([k]) => [k, entry[k] ? String(entry[k]) : '']), ['wps', toBox(entry.wps)], ['cash', toBox(entry.cash)], ['difference', toBox(entry.difference)],
  ]));
  const [remark, setRemark] = useState(entry.remark);
  const [ov, setOv] = useState<Record<string, { days: Num; messDays: Num; extraOt: Num; holidayOt: Num }>>(() =>
    Object.fromEntries(mine.map((o) => [o.site, { days: toBox(o.days), messDays: toBox(o.messDays), extraOt: toBox(o.extraOt), holidayOt: toBox(o.holidayOt) }])));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const draftOverrides = (): LineOverride[] => Object.entries(ov).map(([site, x]) => ({
    w: row.w, site, days: toNum(x.days), messDays: toNum(x.messDays), extraOt: toNum(x.extraOt), holidayOt: toNum(x.holidayOt),
  }));
  const draftEntry = (): PayEntry => ({
    w: row.w, training: toNum(e.training) ?? 0, insurance: toNum(e.insurance) ?? 0, advance: toNum(e.advance) ?? 0, messDed: toNum(e.messDed) ?? 0,
    adjPlus: toNum(e.adjPlus) ?? 0, adjMinus: toNum(e.adjMinus) ?? 0, paid: toNum(e.paid) ?? 0,
    wps: toNum(e.wps), cash: toNum(e.cash), difference: toNum(e.difference), remark,
  });

  // From attendance only (for the grey hints), and with what is typed now.
  const base = useMemo(() => (w && !locked ? payRow(w, ym, entry, others) : row), [w, locked, ym]); // eslint-disable-line react-hooks/exhaustive-deps
  const bad = Object.values(e).some((v) => v.trim() !== '' && !isFinite(Number(v.replace(',', '.'))))
    || Object.values(ov).some((x) => Object.values(x).some((v) => v.trim() !== '' && !(Number(v.replace(',', '.')) >= 0)));
  const live = w && !locked && !bad ? payRow(w, ym, draftEntry(), [...others, ...draftOverrides()]) : row;

  const baseLine = (site: string) => base.lines.find((l) => l.siteId === site);
  const siteIds = [...new Set([...live.lines.map((l) => l.siteId), ...Object.keys(ov)])];
  const addable = db.sites.filter((s) => s.active && !siteIds.includes(s.id));
  const setLine = (site: string, k: 'days' | 'messDays' | 'extraOt' | 'holidayOt', v: string) =>
    setOv((x) => ({ ...x, [site]: { ...(x[site] ?? { days: '', messDays: '', extraOt: '', holidayOt: '' }), [k]: clean(v) } }));

  async function save(ev: FormEvent) {
    ev.preventDefault();
    if (bad) return setErr(t('pay_bad_number'));
    const d = draftEntry();
    if ([d.training, d.insurance, d.advance, d.messDed, d.adjPlus, d.adjMinus, d.paid, d.wps ?? 0, d.cash ?? 0].some((n) => n < 0)) return setErr(t('pay_bad_number'));
    setErr(''); setBusy(true);
    try {
      await savePayInput(ym, d, draftOverrides());
      closeModal();
      toast(t('saved'));
    } catch (x) { setErr(errText(x)); }
    finally { setBusy(false); }
  }

  const pkg = packageFor(row.w, ym);
  const changePackage = () => w && openModal(<PackageDialog w={w} starts={ym} onDone={() => openModal(<PayDialog ym={ym} row={payRow(w, ym, draftEntry(), [...others, ...draftOverrides()])} locked={locked} />, { wide: true })} />);
  const ro = locked || !w;
  const box = (site: string, k: 'days' | 'messDays' | 'extraOt' | 'holidayOt', fromAtt: number | undefined) => (
    <input className="rate" type="text" inputMode="decimal" dir="ltr" disabled={ro} value={ov[site]?.[k] ?? ''}
      placeholder={fromAtt == null ? '0' : String(Math.round(fromAtt * 100) / 100)} onChange={(ev) => setLine(site, k, ev.target.value)}
      aria-label={`${t(`pl_${k}` as 'pl_days')} · ${db.siteMap[site]?.name ?? ''}`} />
  );

  const dedTotal = live.training + live.insurance + live.advance + live.messDed;
  return (
    <form className="stack" style={{ gap: 14 }} onSubmit={save} noValidate>
      <div>
        <h2>{row.name}</h2>
        <p className="small muted" style={{ marginTop: 6 }}>
          <span dir="ltr">{row.code}</span>{[row.designation, row.company, monthName(ym)].filter(Boolean).map((x) => ` · ${x}`).join('')}
          {w && <> · <Link to={`${w.kind === 'employee' ? '/employees' : '/workers'}/${w.id}`} onClick={closeModal}>{t('pay_open_person')}</Link></>}
        </p>
      </div>

      <section className="paybox">
        <div className="row between">
          <b>{t('pk_title')}</b>
          {!ro && <button type="button" className="btn ghost sm" onClick={changePackage}><Icon name="edit" />{pkg ? t('pk_change') : t('pk_add')}</button>}
        </div>
        {row.hasPackage ? (
          <dl className="pkg-grid">
            <Kv k={t('pk_basic')} v={aed(row.basic)} />
            <Kv k={t('pk_transport')} v={aed(row.transport)} />
            <Kv k={t('pk_housing')} v={aed(row.housing)} />
            <Kv k={t('pk_mess')} v={aed(row.mess)} />
            <Kv k={t('ps_package_gross')} v={<b>{aed(row.packageGross)}</b>} />
            <Kv k={t('pk_contract')} v={row.contractSalary ? aed(row.contractSalary) : '—'} />
          </dl>
        ) : <p className="small warn-t" style={{ margin: 0 }}>{t('pay_no_package_body')}</p>}
        {row.hasPackage && <small className="muted">{row.otInBasic ? t('pk_ot_in_basic_on', { ot: db.settings.rules.dailyOtMin / 60 }) : t('pk_ot_in_basic_off')}{pkg ? ` · ${t('pk_from', { month: monthName(pkg.starts) })}` : ''}</small>}
      </section>

      <div className="table-wrap flat">
        <table className="paytable plines">
          <thead>
            <tr>
              <th>{t('ps_project')}</th><th className="r">{t('pl_days')}</th><th className="r">{t('pl_messDays')}</th>
              <th className="r">{t('pl_extraOt')}</th><th className="r">{t('pl_holidayOt')}</th>
              <th className="r hide-m">{t('ps_earned_basic')}</th><th className="r hide-m">{t('ps_ot_pay')}</th><th className="r hide-m">{t('ps_allowances')}</th><th className="r">{t('ps_gross')}</th>
            </tr>
          </thead>
          <tbody>
            {siteIds.map((site) => {
              const l = live.lines.find((x) => x.siteId === site), b = baseLine(site);
              return (
                <tr key={site}>
                  <td><b>{db.siteMap[site]?.name ?? '—'}</b></td>
                  <td className="r">{box(site, 'days', b?.days)}</td>
                  <td className="r">{box(site, 'messDays', b?.messDays)}</td>
                  <td className="r">{box(site, 'extraOt', b?.extraOt)}</td>
                  <td className="r">{box(site, 'holidayOt', b?.holidayOt)}</td>
                  <td className="r num hide-m">{l ? aed(l.earnedBasic) : '—'}</td>
                  <td className="r num hide-m">{l ? aed(l.otPay) : '—'}</td>
                  <td className="r num hide-m">{l ? aed(l.allowances) : '—'}</td>
                  <td className="r num"><b>{l ? aed(l.gross) : '—'}</b></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!ro && (
        <div className="row between" style={{ marginTop: -6 }}>
          <small className="muted">{t('pay_lines_hint')}</small>
          {addable.length > 0 && (
            <select className="sm-select" value="" onChange={(ev) => { if (ev.target.value) setLine(ev.target.value, 'days', '0'); }} aria-label={t('pay_add_project')}>
              <option value="">{t('pay_add_project')}</option>
              {addable.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
        </div>
      )}

      <div className="pe-grid">
        {MONEY.map(([k, label]) => (
          <Field key={k} label={t(label as 'pe_training')}>
            <input type="text" inputMode="decimal" dir="ltr" disabled={ro} value={e[k]} placeholder="0" onChange={(ev) => setE((x) => ({ ...x, [k]: clean(ev.target.value) }))} />
          </Field>
        ))}
        <Field label={t('pe_wps')} hint={pkg?.wps ? t('pe_wps_hint', { n: aed(pkg.wps) }) : undefined}>
          <input type="text" inputMode="decimal" dir="ltr" disabled={ro} value={e.wps} placeholder={pkg?.wps ? String(pkg.wps) : '0'} onChange={(ev) => setE((x) => ({ ...x, wps: clean(ev.target.value) }))} />
        </Field>
        <Field label={t('pe_cash')}><input type="text" inputMode="decimal" dir="ltr" disabled={ro} value={e.cash} placeholder="0" onChange={(ev) => setE((x) => ({ ...x, cash: clean(ev.target.value) }))} /></Field>
        <Field label={t('pe_difference')}><input type="text" inputMode="decimal" dir="ltr" disabled={ro} value={e.difference} placeholder="0" onChange={(ev) => setE((x) => ({ ...x, difference: clean(ev.target.value) }))} /></Field>
      </div>
      <Field label={t('pe_remark')}><input type="text" disabled={ro} value={remark} maxLength={120} onChange={(ev) => setRemark(ev.target.value)} placeholder={t('pe_remark_ph')} /></Field>

      <dl className="pay-sum">
        <Kv k={t('ps_gross')} v={aed(live.gross)} />
        <Kv k={t('pay_deductions')} v={dedTotal ? <span dir="ltr">−{aed(dedTotal)}</span> : '0'} />
        <Kv k={t('pay_adjustment')} v={<span dir="ltr">{aed(live.adjPlus - live.adjMinus)}</span>} />
        <Kv k={t('ps_net')} v={aed(live.net)} />
        <Kv k={t('pe_paid')} v={live.paid ? <span dir="ltr">−{aed(live.paid)}</span> : '0'} />
        <Kv k={t('ps_payable')} v={<b>{t('currency')} {aed(live.payable)}</b>} />
      </dl>

      {locked && <div className="note">{t('pay_locked_dialog')}</div>}
      {err && <div className="note bad" role="alert">{err}</div>}
      <div className="row">
        {!ro && <button className="btn" type="submit" style={{ flex: 1 }} disabled={busy}>{busy ? t('saving') : t('save')}</button>}
        <button className="btn ghost" type="button" onClick={closeModal} disabled={busy}>{ro ? t('close') : t('cancel')}</button>
      </div>
    </form>
  );
}

function Kv({ k, v }: { k: string; v: ReactNode }) {
  return <div><dt>{k}</dt><dd className="num">{v}</dd></div>;
}

