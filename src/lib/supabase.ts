import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const env = import.meta.env;
const url: string | undefined = env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL;
const key: string | undefined =
  env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const showDemoAccounts = String(env.VITE_SHOW_DEMO_ACCOUNTS ?? 'true') !== 'false';

// "Keep me signed in": remembered sessions live in localStorage, others only for this tab.
const REMEMBER_KEY = 'nec-remember';
export function setRemember(on: boolean) {
  try { localStorage.setItem(REMEMBER_KEY, on ? '1' : '0'); } catch { /* storage blocked */ }
}
const remember = () => { try { return localStorage.getItem(REMEMBER_KEY) !== '0'; } catch { return true; } };
const sessionStore = {
  getItem(k: string) {
    try { return localStorage.getItem(k) ?? sessionStorage.getItem(k); } catch { return null; }
  },
  setItem(k: string, v: string) {
    try {
      if (remember()) { localStorage.setItem(k, v); sessionStorage.removeItem(k); }
      else { sessionStorage.setItem(k, v); localStorage.removeItem(k); }
    } catch { /* storage blocked */ }
  },
  removeItem(k: string) {
    try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch { /* storage blocked */ }
  },
};

export const supabase: SupabaseClient | null = url && key
  ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, storage: sessionStore, storageKey: 'nec-attendance-auth' } })
  : null;

export const isConfigured = !!supabase;
