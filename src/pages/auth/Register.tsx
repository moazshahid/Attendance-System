import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../auth/AuthProvider';
import { Icon } from '../../components/Icon';
import { AuthLayout, EMAIL_RE, PasswordInput, pwProblem } from './AuthLayout';

export default function Register() {
  const { register } = useAuth();
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    const em = email.trim().toLowerCase();
    if (!code.trim()) return setErr('Enter the employee number from your badge.');
    if (!EMAIL_RE.test(em)) return setErr('Enter a valid email address.');
    const pp = pwProblem(pw); if (pp) return setErr(pp);
    if (pw !== pw2) return setErr('The two passwords do not match.');
    setErr(''); setBusy(true);
    const res = await register(code, em, pw).catch(() => 'Something went wrong. Please try again.');
    setBusy(false);
    if (res === 'CONFIRM_EMAIL') setSent(true);
    else if (res) setErr(res);
  }

  if (sent) {
    return (
      <AuthLayout alt={<>Confirmed already? <Link className="linkbtn strong" to="/signin">Sign in</Link></>}>
        <div className="so">
          <div className="so-ic" aria-hidden="true"><Icon name="mail" /></div>
          <h1>Check your email</h1>
          <p className="auth-sub">We sent a confirmation link to <b>{email}</b>. Open it to finish creating your account.</p>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout alt={<>Already have an account? <Link className="linkbtn strong" to="/signin">Sign in</Link></>}>
      <form className="auth-form" onSubmit={submit} noValidate>
        <div><h1>Create your account</h1><p className="auth-sub">You’ll need the employee number printed on your ID badge.</p></div>
        <label className="f">Employee number
          <span className="ifield"><Icon name="badge" /><input type="text" id="au-code" placeholder="NEC-0042" autoComplete="off" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} required autoFocus /></span>
        </label>
        <label className="f">Work email
          <span className="ifield"><Icon name="mail" /><input type="email" id="au-email" autoComplete="email" placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} required /></span>
        </label>
        <div className="f"><label htmlFor="au-pw">Password</label><PasswordInput id="au-pw" autoComplete="new-password" value={pw} onChange={setPw} /><small className="f-hint">At least 8 characters, including a letter and a number.</small></div>
        <div className="f"><label htmlFor="au-pw2">Confirm password</label><PasswordInput id="au-pw2" autoComplete="new-password" value={pw2} onChange={setPw2} /></div>
        {err && <div className="auth-err" role="alert">{err}</div>}
        <button className="btn auth-submit" type="submit" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
        <p className="auth-fine">New accounts get Employee access. Your HR Admin can change it.</p>
      </form>
    </AuthLayout>
  );
}
