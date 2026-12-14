import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const env = import.meta.env;
const url: string | undefined = env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL;
const key: string | undefined =
  env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

// "Keep me signed in": remembered sessions live in localStorage, others only for this tab.
// A gate phone should stay signed in so it can keep scanning and uploading offline scans.
const REMEMBER_KEY = 'att-remember';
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

// Construction sites often have a weak signal: give up on a request after 25 seconds instead
// of waiting minutes, so a waiting scan is kept on the phone and tried again later.
const TIMEOUT_MS = 25_000;
const fetchWithTimeout: typeof fetch = (input, init) => {
  const ctl = new AbortController();
  const outer = init?.signal;
  if (outer) { if (outer.aborted) ctl.abort(outer.reason); else outer.addEventListener('abort', () => ctl.abort(outer.reason), { once: true }); }
  const id = setTimeout(() => ctl.abort(new DOMException('Network timeout', 'TimeoutError')), TIMEOUT_MS);
  return fetch(input, { ...init, signal: ctl.signal })
    .catch((e: unknown) => { throw ctl.signal.aborted && !outer?.aborted ? new TypeError('Failed to fetch (timeout)') : e; })
    .finally(() => clearTimeout(id));
};

export const supabase: SupabaseClient | null = url && key
  ? createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage: sessionStore, storageKey: 'att-auth' },
    global: { fetch: fetchWithTimeout },
  })
  : null;

export const isConfigured = !!supabase;
