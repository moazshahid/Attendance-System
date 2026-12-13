import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router';
import { AuthProvider, useAuth } from './auth/AuthProvider';
import { UIProvider } from './components/Overlay';
import { Denied } from './components/ui';
import AppShell from './layout/AppShell';
import { db } from './data/store';
import { homeFor, inScope, navFor, pathFor, type View } from './lib/access';
import { isConfigured } from './lib/supabase';
import SignIn from './pages/auth/SignIn';
import Register from './pages/auth/Register';
import SignedOut from './pages/auth/SignedOut';
import ResetPassword from './pages/auth/ResetPassword';
import Setup from './pages/Setup';

// Each page is its own chunk, loaded when first opened.
const MyDay = lazy(() => import('./pages/MyDay'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Profile = lazy(() => import('./pages/Profile'));
const Approvals = lazy(() => import('./pages/Approvals'));
const Reports = lazy(() => import('./pages/Reports'));
const Settings = lazy(() => import('./pages/Settings'));
const Access = lazy(() => import('./pages/Access'));
const Scan = lazy(() => import('./pages/Scan'));
const Badges = lazy(() => import('./pages/Badges'));

const Loading = ({ text = 'Loading…' }: { text?: string }) => <div className="auth-loading">{text}</div>;

/** Only people whose role includes this page may open it. */
function RequireView({ v, children }: { v: View; children: ReactNode }) {
  const { me } = useAuth();
  if (!me) return null;
  if (!navFor(me).some((n) => n.v === v)) return <Navigate to={pathFor(homeFor(me))} replace />;
  return <>{children}</>;
}
function RequireProfile() {
  const { me } = useAuth();
  const { id } = useParams();
  const emp = db.EMPMAP[Number(id)];
  if (!me) return null;
  const n = navFor(me).map((x) => x.v);
  if (!emp || !inScope(me, emp.id) || !(n.includes('dashboard') || n.includes('myday'))) return <Denied />;
  return <Profile key={emp.id} emp={emp} />;
}

function AppRoutes() {
  const { phase, me, error, signOut } = useAuth();
  if (phase === 'loading') return <Loading />;
  if (phase === 'error') return <div className="auth-loading"><div className="card" style={{ maxWidth: 480 }}><h2>Could not load the app</h2><p className="muted small" style={{ margin: '8px 0 12px' }}>{error}</p><button className="btn" onClick={() => location.reload()}>Try again</button></div></div>;
  if (phase === 'noprofile') return <div className="auth-loading"><div className="card" style={{ maxWidth: 480 }}><h2>No access yet</h2><p className="muted small" style={{ margin: '8px 0 12px' }}>Your sign-in works, but no role has been assigned to it. Ask the Owner or HR Admin to give you access.</p><button className="btn ghost" onClick={() => signOut()}>Sign out</button></div></div>;

  if (phase === 'signedout' || !me) {
    return (
      <Routes>
        <Route path="/signin" element={<SignIn />} />
        <Route path="/register" element={<Register />} />
        <Route path="/signed-out" element={<SignedOut />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="*" element={<SignedOutRedirect />} />
      </Routes>
    );
  }

  const home = pathFor(homeFor(me));
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route element={<AppShell />}>
          <Route path="/my-day" element={<RequireView v="myday"><MyDay /></RequireView>} />
          <Route path="/dashboard" element={<RequireView v="dashboard"><Dashboard /></RequireView>} />
          <Route path="/people/:id" element={<RequireProfile />} />
          <Route path="/scan" element={<RequireView v="scan"><Scan /></RequireView>} />
          <Route path="/approvals" element={<RequireView v="approvals"><Approvals /></RequireView>} />
          <Route path="/reports" element={<RequireView v="reports"><Reports /></RequireView>} />
          <Route path="/badges" element={<RequireView v="badges"><Badges /></RequireView>} />
          <Route path="/settings" element={<RequireView v="settings"><Settings /></RequireView>} />
          <Route path="/access" element={<RequireView v="access"><Access /></RequireView>} />
        </Route>
        <Route path="*" element={<Navigate to={home} replace />} />
      </Routes>
    </Suspense>
  );
}

/** After signing out, show the signed-out page once; otherwise go to sign in. */
function SignedOutRedirect() {
  const { outEmail } = useAuth();
  return <Navigate to={outEmail ? '/signed-out' : '/signin'} replace />;
}

export default function App() {
  if (!isConfigured) return <Setup />;
  return (
    <BrowserRouter>
      <UIProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </UIProvider>
    </BrowserRouter>
  );
}
