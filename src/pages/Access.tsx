import { useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { Confirm, useUI } from '../components/Overlay';
import { Av, Denied, Field, OptionChip, PageHead, Pill, Switch } from '../components/ui';
import { createPerson, removePerson, resetPassword, saveProfile } from '../data/api';
import { db, useDb } from '../data/store';
import { isAdmin, ROLE_DEF, ROLE_LBL } from '../lib/access';
import { selfCheck } from '../lib/selfCheck';
import type { PermKey, Perms, Profile, Role } from '../lib/types';
import { EMAIL_RE, pwProblem } from './auth/AuthLayout';

const PERMS: [PermKey, string][] = [['loc', 'See location'], ['ot', 'See overtime'], ['exp', 'Export'], ['apr', 'Approve'], ['scan', 'Scan badges']];
const PERM_VERB: Record<PermKey, string> = { loc: 'see location', ot: 'see overtime', exp: 'export', apr: 'approve', scan: 'scan badges' };
const ROLES: Role[] = ['hr', 'manager', 'supervisor', 'gatekeeper', 'viewer', 'employee'];
const multiOffice = (r: Role) => r === 'manager' || r === 'viewer' || r === 'gatekeeper';
const locked = (r: Role, p: PermKey) => r === 'owner' || r === 'employee' || r === 'gatekeeper' || (p === 'apr' && (r === 'supervisor' || r === 'viewer')) || (p === 'scan' && r === 'viewer');
const ROLE_NOTE: Partial<Record<Role, string>> = {
  owner: 'The Owner always sees and can do everything.',
  employee: 'Employees see only their own records.',
  supervisor: 'Supervisors are view only. Approve is not available.',
  viewer: 'Viewers are read only. They see only the offices and items you switch on.',
  gatekeeper: 'Gatekeepers only scan badges at their site. They see no reports or records.',
};

function officesText(u: Profile) {
  if (u.role === 'owner' || u.role === 'hr') return 'All offices';
  if ((u.role === 'supervisor' || u.role === 'employee') && u.empId) {
    const e = db.EMPMAP[u.empId];
    return (db.OFFMAP[e?.officeId]?.name ?? '') + (u.role === 'supervisor' ? ' (own team only)' : ' (own records only)');
  }
  return u.offices.map((o) => db.OFFMAP[o]?.name ?? o).join(', ') || 'None';
}

export default function Access() {
  useDb();
  const { me, signOut } = useAuth();
  const { openModal, closeModal, toast } = useUI();
  if (!me || !isAdmin(me)) return <Denied />;

  const persist = async (u: Profile, before: Profile, msg: string) => {
    try { await saveProfile(u); toast(msg); }
    catch (e) { Object.assign(u, before); toast((e as Error).message, { bad: true }); }
  };
  const snap = (u: Profile): Profile => ({ ...u, offices: u.offices.slice(), perms: { ...u.perms } });

  const changeRole = (u: Profile, v: Role) => {
    if ((v === 'employee' || v === 'supervisor') && !u.empId) { toast('Employee and Supervisor logins must be linked to an employee. Use Add person instead.', { bad: true }); return; }
    const before = snap(u);
    u.role = v;
    u.perms = { ...ROLE_DEF[v] };
    if (v === 'hr') u.offices = db.OFFICES.map((o) => o.id);
    else if (multiOffice(v)) { if (!u.offices.length || u.offices.length === db.OFFICES.length) u.offices = [db.OFFICES[0].id]; }
    else if (u.empId) u.offices = [db.EMPMAP[u.empId].officeId];
    void persist(u, before, `${u.name} is now ${ROLE_LBL[v]}. Permissions were set to the role defaults.`);
  };
  const toggleOffice = (u: Profile, o: string, on: boolean) => {
    const before = snap(u);
    u.offices = on ? [...new Set([...u.offices, o])] : u.offices.filter((x) => x !== o);
    void persist(u, before, `${u.name} can now see: ${officesText(u)}.`);
  };
  const togglePerm = (u: Profile, p: PermKey, on: boolean) => {
    const before = snap(u);
    u.perms = { ...u.perms, [p]: on ? 1 : 0 };
    void persist(u, before, `${u.name} ${on ? 'can now' : 'can no longer'} ${PERM_VERB[p]}.`);
  };
  const remove = (u: Profile) => openModal(
    <Confirm bad label="Remove person" text={<>Remove <b>{u.name}</b> from the system? They will no longer be able to sign in.</>}
      onYes={async () => {
        closeModal();
        try {
          await removePerson(u.id);
          if (u.id === me.id) { await signOut('Your account was removed.'); return; }
          toast('Person removed.');
        } catch (e) { toast((e as Error).message, { bad: true }); }
      }} />,
  );

  return (
    <>
      <PageHead title="Access" sub="Choose who sees what. Changes are saved right away and apply the next time that person loads the app.">
        <div className="row">
          <button className="btn alt" onClick={() => openModal(<SelfCheckDialog />)}>Run privacy and totals check</button>
          <button className="btn" onClick={() => openModal(<AddPersonDialog />)}>Add person</button>
        </div>
      </PageHead>
      <div className="grid g2">
        {db.USERS.slice().sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || a.name.localeCompare(b.name)).map((u) => {
          const e = u.empId ? db.EMPMAP[u.empId] : null;
          const ownerLocked = u.role === 'owner' && me.role !== 'owner';
          return (
            <div key={u.id} className="card stack">
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <Av e={e ?? undefined} name={u.name} />
                <div>
                  <b>{u.name}</b>{u.id === me.id && <> <span className="chip">You</span></>}
                  <div className="small acc-mail">{u.email || 'No sign-in'}</div>
                  <div className="small muted">{e ? `${e.code} · ${e.title}` : u.note || 'No employee record'}</div>
                </div>
              </div>
              <div className="fl">
                <Field label="Role">
                  <select value={u.role} disabled={u.role === 'owner'} onChange={(ev) => changeRole(u, ev.target.value as Role)}>
                    {(u.role === 'owner' ? (['owner'] as Role[]) : ROLES).map((r) => <option key={r} value={r}>{ROLE_LBL[r]}</option>)}
                  </select>
                </Field>
                <div className="f">Offices
                  <div className="row" style={{ gap: 6 }}>
                    {multiOffice(u.role)
                      ? db.OFFICES.map((o) => <OptionChip key={o.id} checked={u.offices.includes(o.id)} onChange={(v) => toggleOffice(u, o.id, v)}>{o.name}</OptionChip>)
                      : <span className="muted" style={{ padding: '10px 0' }}>{officesText(u)}</span>}
                  </div>
                </div>
              </div>
              <div className="grid g3" style={{ gap: 4 }}>
                {PERMS.map(([p, l]) => <Switch key={p} checked={!!u.perms[p]} disabled={locked(u.role, p)} onChange={(v) => togglePerm(u, p, v)} label={l} ariaLabel={`${l} for ${u.name}`} />)}
              </div>
              {ROLE_NOTE[u.role] && <div className="small muted">{ROLE_NOTE[u.role]}</div>}
              <div className="row">
                {!ownerLocked && u.email && <button className="btn alt sm" onClick={() => openModal(<ResetPasswordDialog u={u} />)}>Set new password</button>}
                {u.role !== 'owner' && <button className="btn ghost sm" onClick={() => remove(u)}>Remove person</button>}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

function ResetPasswordDialog({ u }: { u: Profile }) {
  const { closeModal, toast } = useUI();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    const p = pwProblem(pw);
    if (p) return setErr(p.replace('the password', 'the new password'));
    setBusy(true);
    try { await resetPassword(u.id, pw); closeModal(); toast(`New password set for ${u.name}. Share it with them privately.`); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <>
      <h2>Set a new password</h2>
      <div className="small muted">For {u.name} ({u.email}). Their other sessions keep working until they expire.</div>
      <Field label="New password" hint="At least 8 characters with a letter and a number">
        <input type="text" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="off" spellCheck={false} />
      </Field>
      {err && <div className="note bad">{err}</div>}
      <div className="row"><button className="btn" style={{ flex: 1 }} disabled={busy} onClick={go}>Save password</button><button className="btn ghost" onClick={closeModal}>Cancel</button></div>
    </>
  );
}

function AddPersonDialog() {
  const { closeModal, toast } = useUI();
  const [role, setRole] = useState<Role>('manager');
  const [emp, setEmp] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [offices, setOffices] = useState<string[]>([]);
  const [perms, setPerms] = useState<Perms>({ ...ROLE_DEF.manager });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const needsEmp = role === 'employee' || role === 'supervisor';
  const taken = new Set(db.USERS.map((u) => u.empId).filter((x) => x != null));

  const pickRole = (r: Role) => { setRole(r); setPerms({ ...ROLE_DEF[r] }); setEmp(''); setOffices(r === 'hr' ? db.OFFICES.map((o) => o.id) : []); };

  const go = async () => {
    if (needsEmp && !emp) return setErr('Choose which employee this login belongs to.');
    if (!needsEmp && name.trim().length < 2) return setErr("Enter the person's name.");
    if (multiOffice(role) && !offices.length) return setErr('Choose at least one office.');
    const e = needsEmp ? db.EMPMAP[+emp] : null;
    if (e && taken.has(e.id)) return setErr(e.name + ' already has a login.');
    const em = email.trim().toLowerCase();
    if (!EMAIL_RE.test(em)) return setErr('Enter a valid email so they can sign in.');
    if (db.USERS.some((u) => u.email?.toLowerCase() === em)) return setErr('Another account already uses this email.');
    const pp = pwProblem(pw);
    if (pp) return setErr(pp.replace('the password', 'the temporary password'));
    setBusy(true);
    try {
      const res = await createPerson({
        role, email: em, password: pw, name: e ? e.name : name.trim(), empId: e ? e.id : null,
        offices: role === 'hr' ? db.OFFICES.map((o) => o.id) : e ? [e.officeId] : offices,
        perms: role === 'employee' ? { ...ROLE_DEF.employee } : perms,
      });
      closeModal();
      toast(`${res.name} added as ${ROLE_LBL[res.role]}. They sign in with ${res.email}.`);
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  };

  return (
    <>
      <h2>Add person</h2>
      <Field label="Role">
        <select value={role} onChange={(e) => pickRole(e.target.value as Role)}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LBL[r]}</option>)}</select>
      </Field>
      {needsEmp ? (
        <Field label="Employee" hint={role === 'supervisor' ? "Sees only this person's own team" : 'Sees only their own records'}>
          <select value={emp} onChange={(e) => setEmp(e.target.value)}>
            <option value="">Choose an employee</option>
            {db.OFFICES.map((o) => (
              <optgroup key={o.id} label={o.name}>
                {db.EMPS.filter((e) => e.officeId === o.id).map((e) => <option key={e.id} value={e.id} disabled={taken.has(e.id)}>{e.code} · {e.name} · {e.title}{taken.has(e.id) ? ' (has a login)' : ''}</option>)}
              </optgroup>
            ))}
          </select>
        </Field>
      ) : (
        <Field label="Full name"><input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Example: Sana Qureshi" /></Field>
      )}
      <div className="fl">
        <Field label="Sign-in email"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" placeholder="name@company.com" /></Field>
        <Field label="Temporary password" hint="Share it with them privately"><input type="text" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="off" spellCheck={false} /></Field>
      </div>
      {multiOffice(role) && (
        <div>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>Offices they can see</div>
          <div className="row">{db.OFFICES.map((o) => <OptionChip key={o.id} checked={offices.includes(o.id)} onChange={(v) => setOffices(v ? [...offices, o.id] : offices.filter((x) => x !== o.id))}>{o.name}</OptionChip>)}</div>
        </div>
      )}
      <div>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>What they can do</div>
        <div className="grid g2" style={{ gap: 2 }}>
          {PERMS.map(([k, l]) => <Switch key={k} checked={!!perms[k]} disabled={locked(role, k)} onChange={(v) => setPerms({ ...perms, [k]: v ? 1 : 0 })} label={l} />)}
        </div>
      </div>
      {err && <div className="note bad">{err}</div>}
      <div className="row"><button className="btn" style={{ flex: 1 }} disabled={busy} onClick={go}>{busy ? 'Adding…' : 'Add person'}</button><button className="btn ghost" onClick={closeModal}>Cancel</button></div>
    </>
  );
}

function SelfCheckDialog() {
  const { closeModal } = useUI();
  const [rs] = useState(selfCheck);
  const ok = rs.every((r) => r.ok);
  return (
    <>
      <h2>Privacy and totals check</h2>
      <div className={`note ${ok ? 'ok' : 'bad'}`}>{ok ? 'All checks passed.' : 'Some checks failed.'}</div>
      <div className="small muted">This checks the rules in the app. The database enforces the same rules separately with Row Level Security.</div>
      <div className="list">
        {rs.map((r, i) => (
          <div key={i} className="item" style={{ cursor: 'default' }}>
            {r.ok ? <Pill tone="ok" icon="✓">Pass</Pill> : <Pill tone="bad" icon="✕">Fail</Pill>}
            <div className="grow">{r.name}{r.detail && <div className="small muted">{r.detail}</div>}</div>
          </div>
        ))}
      </div>
      <button className="btn" onClick={closeModal}>Close</button>
    </>
  );
}
