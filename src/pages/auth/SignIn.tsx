import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { useAuth } from '../../auth/AuthProvider';
import { Icon } from '../../components/Icon';
import { DEMO_ACCOUNTS, ROLE_HUE, TEST_PASSWORD } from '../../data/demoAccounts';
import { ROLE_LBL } from '../../lib/access';
import { showDemoAccounts, supabase } from '../../lib/supabase';
import { AuthLayout, EMAIL_RE, PasswordInput } from './AuthLayout';

export default function SignIn() {
  const { signIn } = useAuth();
  const loc = useLocation();
  const [email, setEmail] = useState((loc.state as { email?: string } | null)?.email ?? '');
  const [pw, setPw] = useState('');
  const [remember, setRemember] = useState(true);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);

  async function go(e?: string, p?: string) {
    const em = (e ?? email).trim().toLowerCase(), pass = p ?? pw;
    if (!EMAIL_RE.test(em)) return setErr('Enter a valid email address.');
    if (!pass) return setErr('Enter your password.');
    setErr(''); setBusy(true);
    const res = await signIn(em, pass, remember).catch(() => 'Something went wrong. Please try again.');
    setBusy(false);
    if (res) setErr(res);
  }
  const submit = (ev: FormEvent) => { ev.preventDefault(); if (!busy) go(); };

  async function sendReset() {
    const em = email.trim().toLowerCase();
    if (!EMAIL_RE.test(em)) { setErr('Enter your email above first, then choose Forgot password.'); return; }
    setErr('');
    const { error } = await supabase!.auth.resetPasswordForEmail(em, { redirectTo: window.location.origin + '/reset-password' });
    setInfo(error ? error.message : `If ${em} has an account, a reset link is on its way. Demo addresses (@nec.test) cannot receive email: ask the HR Admin to set a new password instead.`);
  }

  const demo = showDemoAccounts && (
    <section className="demo-acc" aria-labelledby="da-h">
      <div className="da-head"><h2 id="da-h">Demo accounts</h2><span>Password <code>{TEST_PASSWORD}</code></span></div>
      <ul className="da-list">
        {DEMO_ACCOUNTS.map((a) => (
          <li key={a.email}>
            <button type="button" disabled={busy} onClick={() => { setEmail(a.email); setPw(TEST_PASSWORD); go(a.email, TEST_PASSWORD); }}>
              <span className="da-ic" style={{ ['--h' as string]: ROLE_HUE[a.role] }} aria-hidden="true"><Icon name={a.role} /></span>
              <span className="da-role">{ROLE_LBL[a.role]}</span>
              <span className="da-scope">{a.scope}</span>
              <span className="da-mail">{a.email}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="da-foot">Select an account to sign in with it.</p>
    </section>
  );

  return (
    <AuthLayout alt={<>New employee? <Link className="linkbtn strong" to="/register">Create an account</Link></>} below={demo}>
      <form className="auth-form" onSubmit={submit} noValidate>
        <div><h1>Sign in</h1><p className="auth-sub">Welcome back. Enter your work email to continue.</p></div>
        <label className="f">Work email
          <span className="ifield"><Icon name="mail" /><input type="email" id="au-email" autoComplete="username" placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></span>
        </label>
        <div className="f">
          <div className="f-row"><label htmlFor="au-pw">Password</label><button type="button" className="linkbtn" onClick={() => setHelp(!help)}>Forgot password?</button></div>
          <PasswordInput id="au-pw" autoComplete="current-password" value={pw} onChange={setPw} />
        </div>
        {help && (
          <div className="auth-help">
            We can email you a link to choose a new password. <button type="button" className="linkbtn" onClick={sendReset}>Send reset link</button>
            {info && <div style={{ marginTop: 6 }}>{info}</div>}
          </div>
        )}
        <label className="chk"><input type="checkbox" id="au-remember" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Keep me signed in</label>
        {err && <div className="auth-err" role="alert">{err}</div>}
        <button className="btn auth-submit" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </AuthLayout>
  );
}
