// TEMPORARY, for testing: one-click sign-in with the sample accounts from supabase/seed.sql.
// To remove: delete this file and the <TestAccounts /> line in SignIn.tsx.
import { t, type TKey } from '../../i18n';

export const TEST_PASSWORD = 'LocalTest123';
const ACCOUNTS: { email: string; role: TKey; note: string }[] = [
  { email: 'owner@local.test', role: 'role_owner', note: '' },
  { email: 'admin@local.test', role: 'role_admin', note: '' },
  { email: 'supervisor1@local.test', role: 'role_supervisor', note: 'North Site + Warehouse' },
  { email: 'supervisor2@local.test', role: 'role_supervisor', note: 'South Site' },
  { email: 'reception@local.test', role: 'role_reception', note: '' },
];

export function TestAccounts({ busy, onPick }: { busy: boolean; onPick: (email: string, password: string) => void }) {
  return (
    <div className="testacc">
      <div className="testacc-h"><b>{t('test_accounts')}</b><small>{t('test_accounts_hint', { pw: TEST_PASSWORD })}</small></div>
      <div className="testacc-list">
        {ACCOUNTS.map((a) => (
          <button key={a.email} type="button" className="testacc-b" disabled={busy} onClick={() => onPick(a.email, TEST_PASSWORD)}>
            <b>{t(a.role)}</b><small dir="ltr">{a.email}</small>{a.note && <small>{a.note}</small>}
          </button>
        ))}
      </div>
      <small className="testacc-pins">{t('test_pins_hint')}</small>
    </div>
  );
}
