// Supabase session + the signed-in person's profile + loading their data.
// If the phone has no internet when the app opens, it starts from the copy kept on the
// device (src/data/cache.ts) so the gate scanner still works, and reloads once online.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppError, bootFromCache, fetchMyProfile, loadBase, syncClock, toAppError, touchMe } from '../data/api';
import { clearBoot, loadBoot, storedUserId } from '../data/cache';
import { db, resetStore } from '../data/store';
import { getLang, setLang } from '../i18n';
import { setRemember, supabase } from '../lib/supabase';
import type { Profile } from '../lib/types';

export type Phase = 'loading' | 'signedout' | 'noprofile' | 'inactive' | 'ready' | 'error';
interface AuthCtx {
  phase: Phase;
  me: Profile | null;
  error: string;
  /** Running from the copy on this device (no internet when the app opened). */
  offline: boolean;
  signIn: (email: string, password: string, remember: boolean) => Promise<string | null>;
  signOut: () => Promise<void>;
  /** Load everything again for the current session. */
  restart: () => Promise<void>;
  changeLang: (l: 'en' | 'ar') => void;
}
const Ctx = createContext<AuthCtx | null>(null);
export const useAuth = () => { const c = useContext(Ctx); if (!c) throw new Error('useAuth outside provider'); return c; };

const langChosenOnDevice = () => { try { return localStorage.getItem('att-lang') != null; } catch { return false; } };
const isOfflineError = (e: unknown) => (e instanceof AppError ? e.code === 'offline' : toAppError(e as Error).code === 'offline');

export function AuthProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [me, setMe] = useState<Profile | null>(null);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const loadingFor = useRef<string | null>(null);
  const userRef = useRef<string | null>(null);

  const startOffline = useCallback((userId: string) => {
    const b = loadBoot(userId);
    if (!b || !b.profile.active) return false;
    bootFromCache(b);
    userRef.current = userId;
    setMe(b.profile);
    setOffline(true);
    setPhase('ready');
    return true;
  }, []);

  const start = useCallback(async (userId: string) => {
    if (loadingFor.current === userId) return;
    loadingFor.current = userId;
    if (userRef.current && userRef.current !== userId) { resetStore(); setMe(null); }
    if (!db.loaded) setPhase('loading');
    try {
      const p = await fetchMyProfile(userId);
      userRef.current = userId;
      if (!p) { clearBoot(userId); setMe(null); setPhase('noprofile'); return; }
      if (!p.active) { clearBoot(userId); setMe(p); setPhase('inactive'); return; }
      // The language chosen on this device wins; otherwise use the one HR chose for the person.
      if (langChosenOnDevice()) p.lang = getLang(); else setLang(p.lang);
      await loadBase(p);
      setMe(p);
      setOffline(false);
      setPhase('ready');
      void touchMe(getLang()).catch(() => undefined);
    } catch (e) {
      if (isOfflineError(e) && startOffline(userId)) return;
      setError((e as Error).message);
      setPhase('error');
    } finally {
      loadingFor.current = null;
    }
  }, [startOffline]);

  useEffect(() => {
    if (!supabase) return;
    let live = true;
    supabase.auth.getSession().then(({ data, error: e }) => {
      if (!live) return;
      if (data.session) { void start(data.session.user.id); return; }
      // No usable session: either signed out, or the token could not be refreshed offline.
      const uid = storedUserId();
      if (e && uid && isOfflineError(e) && startOffline(uid)) return;
      setPhase('signedout');
    }).catch(() => {
      const uid = storedUserId();
      if (!(uid && startOffline(uid))) setPhase('signedout');
    });
    const { data: sub } = supabase.auth.onAuthStateChange((ev, session) => {
      // Supabase asks not to call it from inside this callback, so start on the next tick.
      if (ev === 'SIGNED_OUT') {
        userRef.current = null;
        resetStore(); setMe(null); setOffline(false); setPhase('signedout');
      } else if ((ev === 'SIGNED_IN' || ev === 'PASSWORD_RECOVERY') && session) {
        if (session.user.id !== userRef.current || !db.loaded) window.setTimeout(() => void start(session.user.id), 0);
      }
    });
    return () => { live = false; sub.subscription.unsubscribe(); };
  }, [start, startOffline]);

  // Opened without internet: load properly as soon as the connection is back.
  useEffect(() => {
    if (!offline || !supabase) return;
    const retry = async () => {
      const { data } = await supabase!.auth.getSession().catch(() => ({ data: { session: null } }));
      if (data.session) void start(data.session.user.id);
    };
    window.addEventListener('online', retry);
    const id = window.setInterval(() => { if (navigator.onLine) void retry(); }, 60_000);
    return () => { window.removeEventListener('online', retry); window.clearInterval(id); };
  }, [offline, start]);

  // Keep the clock corrected and "last seen" fresh while the app is open.
  useEffect(() => {
    if (phase !== 'ready' || offline) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      void syncClock().catch(() => undefined);
      void touchMe().catch(() => undefined);
    }, 10 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [phase, offline]);

  const signIn = useCallback(async (email: string, password: string, remember: boolean) => {
    if (!supabase) return 'config';
    setRemember(remember);
    const { data, error: e } = await supabase.auth.signInWithPassword({ email, password });
    if (e || !data.session) {
      const m = e?.message ?? '';
      if (/invalid/i.test(m)) return 'bad_login';
      if (/fetch|network/i.test(m)) return 'offline';
      if (/rate|too many/i.test(m)) return 'too_many';
      return 'unknown';
    }
    await start(data.session.user.id);
    return null;
  }, [start]);

  const signOut = useCallback(async () => {
    const uid = userRef.current;
    if (supabase) await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    if (uid) clearBoot(uid);
    userRef.current = null;
    resetStore();
    setMe(null);
    setOffline(false);
    setPhase('signedout');
  }, []);

  const restart = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.auth.getSession();
    if (data.session) { db.loaded = false; await start(data.session.user.id); }
  }, [start]);

  const changeLang = useCallback((l: 'en' | 'ar') => {
    setLang(l);
    if (db.me) { db.me.lang = l; if (!db.offline) void touchMe(l).catch(() => undefined); }
  }, []);

  const value = useMemo(() => ({ phase, me, error, offline, signIn, signOut, restart, changeLang }),
    [phase, me, error, offline, signIn, signOut, restart, changeLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
