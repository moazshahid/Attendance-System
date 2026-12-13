import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { DOWL, MON, dParse, fmtT } from '../../lib/format';
import { curMin, today } from '../../lib/clock';
import { toggleTheme, useTheme } from '../../lib/theme';

function useNowLabel() {
  const make = () => { const d = dParse(today()); return `${DOWL[d.getDay()]}, ${d.getDate()} ${MON[d.getMonth()]} · ${fmtT(curMin())}`; };
  const [s, set] = useState(make);
  useEffect(() => { const id = window.setInterval(() => set(make()), 1000); return () => window.clearInterval(id); }, []);
  return s;
}

/** Shared frame for the sign-in, create-account and signed-out screens. */
export function AuthLayout({ children, alt, below }: { children: ReactNode; alt?: ReactNode; below?: ReactNode }) {
  const now = useNowLabel();
  const theme = useTheme();
  return (
    <div className="auth">
      <header className="auth-top">
        <div className="auth-brand"><span className="auth-mark" aria-hidden="true">N</span>NEC Attendance</div>
        <div className="auth-now"><span className="live-dot" aria-hidden="true" /><span>{now}</span></div>
      </header>
      <main className="auth-card">{children}</main>
      {alt && <p className="auth-alt">{alt}</p>}
      {below}
      <footer className="auth-foot">
        <span className="af-item"><Icon name="lock" />Secured by Supabase Auth</span>
        <span className="af-sep" aria-hidden="true">·</span>
        <span className="af-item">Attendance is sample data</span>
        <span className="af-sep" aria-hidden="true">·</span>
        <button type="button" className="linkbtn af-theme" onClick={toggleTheme}><Icon name="moon" />{theme === 'dark' ? 'Light mode' : 'Dark mode'}</button>
      </footer>
    </div>
  );
}

export function PasswordInput({ id, autoComplete, value, onChange }: { id: string; autoComplete: string; value: string; onChange: (v: string) => void }) {
  const [show, setShow] = useState(false);
  return (
    <span className="pwrow ifield">
      <Icon name="lock" />
      <input type={show ? 'text' : 'password'} id={id} autoComplete={autoComplete} required value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" className="pwtoggle" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? 'Hide' : 'Show'}</button>
    </span>
  );
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function pwProblem(pw: string) {
  if (pw.length < 8) return 'Use at least 8 characters for the password.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Use at least one letter and one number in the password.';
  return '';
}
