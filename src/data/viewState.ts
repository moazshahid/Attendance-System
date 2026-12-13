// Per-session screen state (filters, tabs, "show more" counts) that should survive
// moving between pages, like it did in the single-page version.
import { useReducer } from 'react';
import { lastMonth, today } from '../lib/clock';

export const vs = {
  dash: { date: '', q: '', rq: '', office: 'all', status: 'all', more: false, range: '14', pgrid: false, pshown: 24, flagShown: 10 },
  rep: { ym: '', office: 'all', by: 'office' as 'office' | 'emp', sort: 'name', dir: 1, shown: 30 },
  prof: { ym: '', hl: null as string | null, mode: 'sheet' as 'sheet' | 'cards' },
  appr: { tab: 'pending' as 'pending' | 'history', type: 'all' as 'all' | 'corr' | 'ot', hist: 30 },
  badges: { q: '', office: 'all', shown: 12 },
  from: '' as string,
};

export function resetViewState() {
  vs.dash = { date: today(), q: '', rq: '', office: 'all', status: 'all', more: false, range: '14', pgrid: false, pshown: 24, flagShown: 10 };
  vs.rep = { ym: lastMonth(), office: 'all', by: 'office', sort: 'name', dir: 1, shown: 30 };
  vs.prof = { ym: lastMonth(), hl: null, mode: 'sheet' };
  vs.appr = { tab: 'pending', type: 'all', hist: 30 };
  vs.badges = { q: '', office: 'all', shown: 12 };
}

/** Re-render helper for components that change `vs`. */
export function useRefresh() {
  const [, f] = useReducer((x: number) => x + 1, 0);
  return f as () => void;
}
