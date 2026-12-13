import { useSyncExternalStore } from 'react';

const KEY = 'nec-theme';
const listeners = new Set<() => void>();

export function initTheme() {
  let t: string | null = null;
  try { t = localStorage.getItem(KEY); } catch { /* storage blocked */ }
  document.documentElement.dataset.theme = t === 'light' || t === 'dark' ? t : 'dark';
}
export function toggleTheme() {
  const el = document.documentElement;
  el.dataset.theme = el.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem(KEY, el.dataset.theme); } catch { /* storage blocked */ }
  listeners.forEach((l) => l());
}
export function useTheme() {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => document.documentElement.dataset.theme ?? 'dark');
}
