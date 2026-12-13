import { useState } from 'react';
import type { Role } from '@onemallakhamb/scoring';
import { setRole as saveRole } from '../lib/actions';
import { useAuth } from '../lib/auth';

const ROLES: { role: Role; label: string }[] = [
  { role: 'admin', label: 'Admin (everything)' },
  { role: 'state_admin', label: 'State admin' },
  { role: 'organizer', label: 'Organiser (creates competitions)' },
];

export function Admin() {
  const { claims } = useAuth();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('organizer');
  const [msg, setMsg] = useState('');
  if (!claims.admin) return <p className="empty">Only admins can see this page.</p>;

  const submit = async (enabled: boolean) => {
    setMsg('');
    try {
      await saveRole(email, role, enabled);
      setMsg(`${enabled ? 'Gave' : 'Removed'} ${ROLES.find((r) => r.role === role)!.label.toLowerCase()} ${enabled ? 'to' : 'from'} ${email}. They'll see the change after reloading.`);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <div className="stack" style={{ maxWidth: 560 }}>
      <div>
        <h1>Admin</h1>
        <p className="lede">Give people access. They need to have signed in once.</p>
      </div>
      <fieldset className="stack">
        <legend>Roles</legend>
        <label className="field">
          <span>Email</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
        </label>
        <label className="field">
          <span>Role</span>
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {ROLES.map((r) => (
              <option key={r.role} value={r.role}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <div className="btn-row">
          <button className="btn" disabled={!email} onClick={() => submit(true)}>
            Give role
          </button>
          <button className="btn btn-quiet" disabled={!email} onClick={() => submit(false)}>
            Remove role
          </button>
        </div>
        {msg && <p className={/^(Gave|Removed)/.test(msg) ? 'notice notice-ok' : 'notice notice-error'} role="status">{msg}</p>}
      </fieldset>
    </div>
  );
}
