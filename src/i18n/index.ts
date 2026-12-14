// English and Arabic. t('key', { n: 3 }) returns the text in the current language.
// Arabic switches the whole page to right-to-left.
import { useSyncExternalStore } from 'react';
import { en } from './en';
import { ar } from './ar';

export type Lang = 'en' | 'ar';
export type TKey = keyof typeof en;

const KEY = 'att-lang';
const listeners = new Set<() => void>();
let lang: Lang = (() => {
  try { return localStorage.getItem(KEY) === 'ar' ? 'ar' : 'en'; } catch { return 'en'; }
})();

export const getLang = () => lang;

/** Put the current language on <html> (lang and dir). */
export function applyLang() {
  const el = document.documentElement;
  el.lang = lang;
  el.dir = lang === 'ar' ? 'rtl' : 'ltr';
}

export function setLang(l: Lang) {
  if (l === lang) return;
  lang = l;
  try { localStorage.setItem(KEY, l); } catch { /* storage blocked */ }
  applyLang();
  listeners.forEach((f) => f());
}

export function useLang(): Lang {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => lang);
}

/** t('n_cards', { n: 1 }) uses 'n_cards_one' when that text exists, so counts of one read naturally. */
export function t(key: TKey, vars?: Record<string, string | number | null | undefined>): string {
  if (vars && String(vars.n) === '1' && !key.endsWith('_one') && (key + '_one') in en) key = (key + '_one') as TKey;
  const s: string = (lang === 'ar' ? ar[key] : en[key]) ?? en[key] ?? key;
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (_, k: string) => (vars[k] == null ? '' : String(vars[k])));
}
