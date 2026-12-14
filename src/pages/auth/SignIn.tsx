import { useState, type FormEvent } from 'react';
import { useAuth } from '../../auth/AuthProvider';
import { Icon } from '../../components/Icon';
import { t, type TKey } from '../../i18n';
import { supabase } from '../../lib/supabase';
import { AuthLayout, EMAIL_RE, PasswordInput } from './AuthLayout';
import { TestAccounts } from './TestAccounts';

export default function SignIn() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [remember, setRemember] = useState(true);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [sent, setSent] = useState('');

  async function submit(ev: FormEvent | null, quick?: { email: string; pw: string }) {
    ev?.preventDefault();
    if (busy) return;
    const em = (quick?.email ?? email).trim().toLowerCase();
    const p = quick?.pw ?? pw;
    if (quick) { setEmail(em); setPw(p); }
    if (!EMAIL_RE.test(em)) return setErr(t('enter_valid_email'));
    if (!p) return setErr(t('enter_password'));
    setErr(''); setBusy(true);
    const res = await signIn(em, p, remember).catch(() => 'unknown');
    setBusy(false);
    if (res) setErr(t(('signin_' + res) as TKey) || t('err_unknown'));
  }

  async function sendReset(ev: FormEvent) {
    ev.preventDefault();
    const em = email.trim().toLowerCase();
    if (!EMAIL_RE.test(em)) return setErr(t('enter_valid_email'));
    setErr(''); setBusy(true);
    const { error } = await supabase!.auth.resetPasswordForEmail(em, { redirectTo: window.location.origin + '/welcome' });
    setBusy(false);
    if (error && /fetch|network/i.test(error.message)) return setErr(t('err_offline'));
    if (error && /rate|seconds/i.test(error.message)) return setErr(t('signin_too_many'));
    // Same answer whether or not the address has an account.
    setSent(em);
  }

  if (forgot) {
    return (
      <AuthLayout alt={<button type="button" className="linkbtn strong" onClick={() => { setForgot(false); setSent(''); setErr(''); }}>{t('back_to_signin')}</button>}>
        <form className="auth-form" onSubmit={sendReset} noValidate>
          <div><h1>{t('forgot_title')}</h1><p className="auth-sub">{t('forgot_sub')}</p></div>
          <label className="f">{t('email')}
            <span className="ifield"><Icon name="mail" /><input type="email" autoComplete="username" dir="ltr" placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></span>
          </label>
          {sent && <div className="auth-help" role="status">{t('forgot_sent', { email: sent })}</div>}
          {err && <div className="auth-err" role="alert">{err}</div>}
          <button className="btn auth-submit" type="submit" disabled={busy}>{busy ? t('working') : t('send_reset_link')}</button>
          <p className="auth-fine">{t('forgot_fine')}</p>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout alt={t('no_account_hint')}>
      <form className="auth-form" onSubmit={submit} noValidate>
        <div><h1>{t('signin_title')}</h1><p className="auth-sub">{t('signin_sub')}</p></div>
        <label className="f">{t('email')}
          <span className="ifield"><Icon name="mail" /><input type="email" autoComplete="username" dir="ltr" placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></span>
        </label>
        <div className="f">
          <div className="f-row"><label htmlFor="au-pw">{t('password')}</label><button type="button" className="linkbtn" onClick={() => { setForgot(true); setErr(''); }}>{t('forgot_password')}</button></div>
          <PasswordInput id="au-pw" autoComplete="current-password" value={pw} onChange={setPw} />
        </div>
        <label className="chk"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> {t('keep_signed_in')}</label>
        {err && <div className="auth-err" role="alert">{err}</div>}
        <button className="btn auth-submit" type="submit" disabled={busy}>{busy ? t('signing_in') : t('signin_btn')}</button>
        <TestAccounts busy={busy} onPick={(e, p) => void submit(null, { email: e, pw: p })} />
      </form>
    </AuthLayout>
  );
}
