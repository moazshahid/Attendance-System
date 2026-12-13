// Supabase Auth session + the signed-in person's profile + loading their data.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { checkRegistration, demoTick, fetchProfile, loadAll } from '../data/api';
import { db, resetStore } from '../data/store';
import { setRemember, supabase } from '../lib/supabase';
import type { Profile } from '../lib/types';

type Phase = 'loading' | 'signedout' | 'noprofile' | 'ready' | 'error';
interface AuthCtx {
  phase: Phase;
  me: Profile | null;
  error: string;
  /** Email of the account that just signed out, for the "You're signed out" page. */
  outEmail: string;
  outMsg: string;
  signIn: (email: string, password: string, remember: boolean) => Promise<string | null>;
  register: (code: string, email: string, password: string) => Promise<string | null>;
  signOut: (msg?: string) => Promise<void>;
  reload: () => Promise<void>;
}
const Ctx = createContext<AuthCtx | null>(null);
export const useAuth = () => { const c = useContext(Ctx); if (!c) throw new Error('useAuth outside provider'); return c; };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [me, setMe] = useState<Profile | null>(null);
  const [error, setError] = useState('');
  const [out, setOut] = useState({ email: '', msg: '' });
  const loadingFor = useRef<string | null>(null);

  const start = useCallback(async (userId: string) => {
    if (loadingFor.current === userId) return;
    loadingFor.current = userId;
    setPhase('loading');
    try {
      const p = await fetchProfile(userId);
      if (!p) { setMe(null); setPhase('noprofile'); return; }
      await loadAll(p);
      setMe(p);
      setPhase('ready');
    } catch (e) {
      setError((e as Error).message);
      setPhase('error');
    } finally {
      loadingFor.current = null;
    }
  }, []);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) start(data.session.user.id); else setPhase('signedout');
    });
    const { data: sub } = supabase.auth.onAuthStateChange((ev, session) => {
      if (ev === 'SIGNED_OUT') { resetStore(); setMe(null); setPhase('signedout'); }
      if (ev === 'SIGNED_IN' && session && !db.loaded) start(session.user.id);
    });
    return () => sub.subscription.unsubscribe();
  }, [start]);

  // Keep the shared sample data moving (people arriving, leaving) while the app is open.
  useEffect(() => {
    if (phase !== 'ready' || !me) return;
    const id = window.setInterval(async () => {
      if (document.hidden) return;
      await demoTick();
      try { await loadAll(me); } catch { /* keep what we have */ }
    }, 5 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [phase, me]);

  const signIn = useCallback(async (email: string, password: string, remember: boolean) => {
    if (!supabase) return 'Supabase is not configured.';
    setRemember(remember);
    const { data, error: e } = await supabase.auth.signInWithPassword({ email, password });
    if (e || !data.session) return /invalid/i.test(e?.message ?? '') ? 'Email or password is incorrect.' : e?.message ?? 'Could not sign in.';
    setOut({ email: '', msg: '' });
    await start(data.session.user.id);
    return null;
  }, [start]);

  const register = useCallback(async (code: string, email: string, password: string) => {
    if (!supabase) return 'Supabase is not configured.';
    const n = parseInt(String(code).replace(/\D/g, ''), 10);
    const empCode = isNaN(n) ? '' : 'NEC-' + String(n).padStart(4, '0');
    const chk = empCode ? await checkRegistration(empCode, email).catch(() => 'error') : 'no_employee';
    if (chk === 'no_employee') return 'That employee number was not found. Check your badge, for example NEC-0042.';
    if (chk === 'has_login') return `${empCode} already has an account. Sign in instead, or ask HR to reset it.`;
    if (chk === 'email_taken') return 'An account with this email already exists.';
    if (chk !== 'ok') return 'Could not check the employee number. Please try again.';
    setRemember(true);
    const { data, error: e } = await supabase.auth.signUp({ email, password, options: { data: { emp_code: empCode }, emailRedirectTo: window.location.origin } });
    if (e) return e.message;
    if (!data.session) return 'CONFIRM_EMAIL';
    await start(data.session.user.id);
    return null;
  }, [start]);

  const signOut = useCallback(async (msg = '') => {
    setOut({ email: me?.email ?? '', msg });
    if (supabase) await supabase.auth.signOut();
    resetStore();
    setMe(null);
    setPhase('signedout');
  }, [me]);

  const reload = useCallback(async () => { if (me) await loadAll(me); }, [me]);

  const value = useMemo(() => ({ phase, me, error, outEmail: out.email, outMsg: out.msg, signIn, register, signOut, reload }),
    [phase, me, error, out, signIn, register, signOut, reload]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
