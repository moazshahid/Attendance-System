import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { supabase } from '../../lib/supabase';
import { AuthLayout, PasswordInput, pwProblem } from './AuthLayout';

/** Landing page for the password-reset email link. */
export default function ResetPassword() {
  const nav = useNavigate();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const pp = pwProblem(pw); if (pp) return setErr(pp);
    if (pw !== pw2) return setErr('The two passwords do not match.');
    setBusy(true);
    const { error } = await supabase!.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setErr(/session/i.test(error.message) ? 'This reset link has expired. Ask for a new one from the sign-in page.' : error.message);
    nav('/', { replace: true });
  }

  return (
    <AuthLayout alt={<Link className="linkbtn strong" to="/signin">Back to sign in</Link>}>
      <form className="auth-form" onSubmit={submit} noValidate>
        <div><h1>Choose a new password</h1><p className="auth-sub">You opened a password reset link. Set a new password to continue.</p></div>
        <div className="f"><label htmlFor="rp-pw">New password</label><PasswordInput id="rp-pw" autoComplete="new-password" value={pw} onChange={setPw} /><small className="f-hint">At least 8 characters, including a letter and a number.</small></div>
        <div className="f"><label htmlFor="rp-pw2">Confirm password</label><PasswordInput id="rp-pw2" autoComplete="new-password" value={pw2} onChange={setPw2} /></div>
        {err && <div className="auth-err" role="alert">{err}</div>}
        <button className="btn auth-submit" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
      </form>
    </AuthLayout>
  );
}
