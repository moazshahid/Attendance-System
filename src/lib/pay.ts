// Pay from hours: normal hours x hourly rate + overtime hours x overtime rate (AED).
// Rates are set per person by the Owner or an admin. Changing a rate changes the pay
// shown for every month, so it is best to set rates before exporting a month.
import { db } from '../data/store';
import { t } from '../i18n';
import type { MonthTotals, Rate, Worker } from './types';

export interface Pay { rate: Rate; normalH: number; otH: number; normal: number; ot: number; total: number }
const r2 = (n: number) => Math.round(n * 100) / 100;

export const rateOf = (id: number): Rate => db.rates[id] ?? { hourly: 0, ot: 0 };

export function payFor(w: Pick<Worker, 'id'>, x: Pick<MonthTotals, 'normal' | 'ot'>): Pay {
  const rate = rateOf(w.id);
  const normalH = r2(x.normal / 60), otH = r2(x.ot / 60);
  const normal = r2(normalH * rate.hourly), ot = r2(otH * rate.ot);
  return { rate, normalH, otH, normal, ot, total: r2(normal + ot) };
}

/** Suggested overtime rate for a normal rate (the workday overtime factor from Settings). */
export const suggestOt = (hourly: number) => r2(hourly * (db.settings.rules.rateWork || 1.25));

/** 1,234.50 — two decimals, Western digits so amounts line up and copy into Excel. */
export const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const moneyLabel = (n: number) => `${t('currency')} ${money(n)}`;
