import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AuthProvider, useAuth } from './auth/AuthProvider';
import { UIProvider } from './components/Overlay';
import { Loading } from './components/ui';
import { t, useLang } from './i18n';
import AppShell from './layout/AppShell';
import { has, homePath, isAdmin, isReception, navFor } from './lib/access';
import { isConfigured } from './lib/supabase';
import { Notice } from './pages/auth/AuthLayout';
import SignIn from './pages/auth/SignIn';
import Welcome from './pages/auth/Welcome';

// Each page is its own file, loaded when first opened.
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Scan = lazy(() => import('./pages/Scan'));
const Sites = lazy(() => import('./pages/Sites'));
const Reception = lazy(() => import('./pages/Reception'));
const WorkerPage = lazy(() => import('./pages/WorkerPage'));
const Cards = lazy(() => import('./pages/Cards'));
const People = lazy(() => import('./pages/People'));
const Settings = lazy(() => import('./pages/Settings'));
const Payroll = lazy(() => import('./pages/Payroll'));

const FullLoading = () => <div className="auth-loading"><Loading /></div>;

function Allow({ ok, children }: { ok: boolean; children: ReactNode }) {
  const { me } = useAuth();
  if (!ok) return <Navigate to={homePath(me)} replace />;
  return <>{children}</>;
}

function AppRoutes() {
  useLang();
  const { phase, me, error, signOut, restart } = useAuth();
  if (phase === 'loading') return <FullLoading />;

  if (phase === 'error') {
    return (
      <Notice title={t('load_failed_title')} actions={<>
        <button className="btn auth-submit" onClick={() => location.reload()}>{t('try_again')}</button>
        <button className="btn ghost auth-submit" onClick={() => signOut()}>{t('sign_out')}</button>
      </>}>
        {t('load_failed_body')}<br /><small className="muted">{error}</small>
      </Notice>
    );
  }
  if (phase === 'noprofile' || phase === 'inactive') {
    return (
      <Notice title={phase === 'inactive' ? t('inactive_title') : t('noprofile_title')}
        actions={<button className="btn ghost auth-submit" onClick={() => signOut()}>{t('sign_out')}</button>}>
        {phase === 'inactive' ? t('inactive_body') : t('noprofile_body')}
      </Notice>
    );
  }

  if (phase === 'signedout' || !me) {
    return (
      <Routes>
        <Route path="/signin" element={<SignIn />} />
        <Route path="/welcome" element={<Welcome />} />
        <Route path="*" element={<Navigate to="/signin" replace />} />
      </Routes>
    );
  }

  if (navFor(me).length === 0) {
    return (
      <Notice title={t('noaccess_title')} actions={<>
        <button className="btn auth-submit" onClick={() => restart()}>{t('check_again')}</button>
        <button className="btn ghost auth-submit" onClick={() => signOut()}>{t('sign_out')}</button>
      </>}>
        {t('noaccess_body')}
      </Notice>
    );
  }

  const admin = isAdmin(me);
  return (
    <Suspense fallback={<FullLoading />}>
      <Routes>
        <Route path="/welcome" element={<Welcome />} />
        <Route element={<AppShell />}>
          <Route path="/workers" element={<Allow ok={admin}><Dashboard key="w" kind="worker" /></Allow>} />
          <Route path="/workers/:id" element={<Allow ok={has(me, 'view')}><WorkerPage /></Allow>} />
          <Route path="/scan" element={<Allow ok={has(me, 'scan')}><Scan /></Allow>} />
          <Route path="/employees" element={<Allow ok={admin}><Dashboard key="e" kind="employee" /></Allow>} />
          <Route path="/employees/:id" element={<Allow ok={admin}><WorkerPage /></Allow>} />
          <Route path="/payroll" element={<Allow ok={admin}><Payroll /></Allow>} />
          <Route path="/reception" element={<Allow ok={admin || isReception(me)}><Reception /></Allow>} />
          <Route path="/sites" element={<Allow ok={admin || me.role === 'supervisor'}><Sites /></Allow>} />
          <Route path="/cards" element={<Allow ok={admin}><Cards /></Allow>} />
          <Route path="/people" element={<Allow ok={admin}><People /></Allow>} />
          <Route path="/settings" element={<Allow ok={admin}><Settings /></Allow>} />
        </Route>
        <Route path="*" element={<Navigate to={homePath(me)} replace />} />
      </Routes>
    </Suspense>
  );
}

function NotConfigured() {
  useLang();
  return (
    <Notice title={t('setup_title')}>
      {t('setup_body')}
      <pre className="codeblock" dir="ltr">{'VITE_SUPABASE_URL=https://xxxx.supabase.co\nVITE_SUPABASE_ANON_KEY=...'}</pre>
    </Notice>
  );
}

export default function App() {
  if (!isConfigured) return <NotConfigured />;
  return (
    <BrowserRouter>
      {/* AuthProvider outside UIProvider: dialogs are drawn by UIProvider and need the session too. */}
      <AuthProvider>
        <UIProvider>
          <AppRoutes />
        </UIProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
