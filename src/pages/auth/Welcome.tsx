// Opened from an invitation or password-reset email: choose a password.
import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { useAuth } from '../../auth/AuthProvider';
import { t } from '../../i18n';
import { homePath } from '../../lib/access';
import { initialLink } from '../../lib/initialUrl';
import { supabase } from '../../lib/supabase';
import { AuthLayout, Notice, PasswordInput, pwProblem } from './AuthLayout';

export default function Welcome() {
  const { me } = useAuth();
  const nav = useNavigate();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  if (!me) {
    if (initialLink.errorCode) {
      return (
        <Notice title={t('link_bad_title')} actions={<a className="btn auth-submit" href="/signin">{t('go_to_signin')}</a>}>
          {t('link_bad_body')}
        </Notice>
      );
    }
    return <Navigate to="/signin" replace />;
  }

  const isReset = initialLink.type === 'recovery';

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    const p = pwProblem(pw);
    if (p) return setErr(p);
    if (pw !== pw2) return setErr(t('pw_no_match'));
    setErr(''); setBusy(true);
    const { error } = await supabase!.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) {
      if (/different/i.test(error.message)) return setErr(t('pw_same'));
      if (/fetch|network/i.test(error.message)) return setErr(t('err_offline'));
      if (/weak|characters/i.test(error.message)) return setErr(t('pw_mix'));
      return setErr(error.message);
    }
    setDone(true);
  }

  if (done) {
    return (
      <Notice tone="ok" title={t('pw_saved_title')} actions={<button className="btn auth-submit" onClick={() => nav(homePath(me), { replace: true })}>{t('continue')}</button>}>
        {t('pw_saved_body', { email: me.email })}
      </Notice>
    );
  }

  return (
    <AuthLayout>
      <form className="auth-form" onSubmit={submit} noValidate>
        <div>
          <h1>{isReset ? t('reset_title') : t('welcome_title', { name: me.name.split(' ')[0] })}</h1>
          <p className="auth-sub">{isReset ? t('reset_sub') : t('welcome_sub')}</p>
        </div>
        <div className="f"><span>{t('email')}</span><input type="email" value={me.email} readOnly dir="ltr" /></div>
        <div className="f"><label htmlFor="w-pw">{t('new_password')}</label><PasswordInput id="w-pw" autoComplete="new-password" value={pw} onChange={setPw} autoFocus /><small className="f-hint">{t('pw_rule')}</small></div>
        <div className="f"><label htmlFor="w-pw2">{t('repeat_password')}</label><PasswordInput id="w-pw2" autoComplete="new-password" value={pw2} onChange={setPw2} /></div>
        {err && <div className="auth-err" role="alert">{err}</div>}
        <button className="btn auth-submit" type="submit" disabled={busy}>{busy ? t('working') : t('save_password')}</button>
        {initialLink.type !== 'invite' && (
          <button type="button" className="linkbtn" onClick={() => nav(homePath(me), { replace: true })} style={{ alignSelf: 'center' }}>{t('skip_for_now')}</button>
        )}
      </form>
    </AuthLayout>
  );
}
