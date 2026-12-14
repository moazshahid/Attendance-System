import { useSyncExternalStore } from 'react';

// Light or dark follows the device until the person picks one; their pick is kept on this device.
const KEY = 'nec-theme';
const listeners = new Set<() => void>();
const media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function stored(): 'light' | 'dark' | null {
  try { const t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : null; } catch { return null; }
}
function apply(theme: 'light' | 'dark') {
  const el = document.documentElement;
  el.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0d1110' : '#13202e');
  listeners.forEach((l) => l());
}

export function initTheme() {
  apply(stored() ?? (media?.matches ? 'dark' : 'light'));
  media?.addEventListener('change', (e) => { if (!stored()) apply(e.matches ? 'dark' : 'light'); });
}
export function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem(KEY, next); } catch { /* storage blocked */ }
  apply(next);
}
export function useTheme() {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => document.documentElement.dataset.theme ?? 'light');
}
