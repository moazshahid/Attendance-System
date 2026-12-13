import { Link, useNavigate } from 'react-router';
import { useAuth } from '../../auth/AuthProvider';
import { Icon } from '../../components/Icon';
import { AuthLayout } from './AuthLayout';

export default function SignedOut() {
  const { outEmail, outMsg } = useAuth();
  const nav = useNavigate();
  return (
    <AuthLayout alt={<>Use a different account? <Link className="linkbtn strong" to="/signin">Sign in with another email</Link></>}>
      <div className="so">
        <div className="so-ic" aria-hidden="true"><Icon name="ok" /></div>
        <h1>You’re signed out</h1>
        <p className="auth-sub">
          {outMsg ? outMsg + ' ' : ''}
          {outEmail ? <>You’ve been signed out of <b>{outEmail}</b>.</> : 'You’ve been signed out.'} If you’re on a shared computer, close this browser window.
        </p>
        <button type="button" className="btn auth-submit" autoFocus onClick={() => nav('/signin', { state: { email: outEmail } })}>Sign in again</button>
      </div>
    </AuthLayout>
  );
}
