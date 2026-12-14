import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { setLang, t, useLang } from '../../i18n';
import { curMin, today } from '../../lib/clock';
import { fmtDateLong, fmtT } from '../../lib/format';
import { toggleTheme, useTheme } from '../../lib/theme';
import { TimeText } from '../../components/Punch';

function useNow() {
  useLang();
  const [, tick] = useState(0);
  useEffect(() => { const id = window.setInterval(() => tick((n) => n + 1), 1000); return () => window.clearInterval(id); }, []);
  return { date: fmtDateLong(today()), min: curMin() };
}

/** Language switch shown on every screen: English ⇄ العربية. */
export function LangSwitch({ className = 'linkbtn af-theme', onChange }: { className?: string; onChange?: (l: 'en' | 'ar') => void }) {
  const lang = useLang();
  const next = lang === 'ar' ? 'en' : 'ar';
  return (
    <button type="button" className={className} onClick={() => (onChange ? onChange(next) : setLang(next))} lang={next}>
      <Icon name="globe" /><span>{lang === 'ar' ? 'English' : 'العربية'}</span>
    </button>
  );
}

/** Shared frame for the sign-in and set-password screens. */
export function AuthLayout({ children, alt }: { children: ReactNode; alt?: ReactNode }) {
  const now = useNow();
  const theme = useTheme();
  return (
    <div className="auth">
      <header className="auth-top">
        <div className="auth-brand"><span className="auth-mark" aria-hidden="true"><Icon name="clock" /></span>{t('app_name')}</div>
        <div className="auth-clock" role="timer" aria-label={`${now.date} ${fmtT(now.min)}`}>
          <div><small><span className="live-dot" aria-hidden="true" />{t('today')}</small><span>{now.date}</span></div>
          <b className="punch" aria-hidden="true"><TimeText min={now.min} /></b>
        </div>
      </header>
      <main className="auth-card">{children}</main>
      {alt && <p className="auth-alt">{alt}</p>}
      <footer className="auth-foot">
        <LangSwitch />
        <span className="af-sep" aria-hidden="true">·</span>
        <button type="button" className="linkbtn af-theme" onClick={toggleTheme}><Icon name={theme === 'dark' ? 'sun' : 'moon'} />{theme === 'dark' ? t('light_mode') : t('dark_mode')}</button>
        <span className="af-sep" aria-hidden="true">·</span>
        <span className="af-item"><Icon name="lock" />{t('secure_note')}</span>
      </footer>
    </div>
  );
}

export function PasswordInput({ id, autoComplete, value, onChange, autoFocus }: { id: string; autoComplete: string; value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <span className="pwrow ifield">
      <Icon name="lock" />
      <input type={show ? 'text' : 'password'} id={id} autoComplete={autoComplete} required value={value} autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)} dir="ltr" />
      <button type="button" className="pwtoggle" onClick={() => setShow(!show)} aria-label={show ? t('hide_password') : t('show_password')}>{show ? t('hide') : t('show')}</button>
    </span>
  );
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Same rule as the server: at least 8 characters with a letter and a number. */
export function pwProblem(pw: string) {
  if (pw.length < 8) return t('pw_short');
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return t('pw_mix');
  return '';
}

/** A centred message on the sign-in background (loading problems, no access, ...). */
export function Notice({ title, children, actions, tone = 'warn' }: { title: string; children?: ReactNode; actions?: ReactNode; tone?: 'warn' | 'ok' }) {
  return (
    <AuthLayout>
      <div className="so">
        <div className={`so-ic ${tone}`} aria-hidden="true"><Icon name={tone === 'ok' ? 'check' : 'warn'} /></div>
        <h1>{title}</h1>
        {children && <div className="auth-sub">{children}</div>}
        {actions && <div className="so-actions">{actions}</div>}
      </div>
    </AuthLayout>
  );
}
