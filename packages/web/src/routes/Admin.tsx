import { useState } from 'react';
import type { Role } from '@onemallakhamb/scoring';
import { setRole as saveRole } from '../lib/actions';
import { useAuth } from '../lib/auth';

const ROLES: { role: Role; label: string }[] = [
  { role: 'admin', label: 'Admin' },
  { role: 'state_admin', label: 'State admin' },
  { role: 'organizer', label: 'Organiser (can create competitions)' },
];

export function Admin() {
  const { claims } = useAuth();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('organizer');
  const [msg, setMsg] = useState('');
  if (!claims.admin) return <p>Admins only.</p>;

  const submit = async (enabled: boolean) => {
    setMsg('');
    try {
      await saveRole(email, role, enabled);
      setMsg(`${enabled ? 'Gave' : 'Removed'} ${role} ${enabled ? 'to' : 'from'} ${email}. They may need to reload the page.`);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <section style={{ display: 'grid', gap: 10, maxWidth: 480 }}>
      <h1>Admin</h1>
      <h2>Roles</h2>
      <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
        {ROLES.map((r) => (
          <option key={r.role} value={r.role}>
            {r.label}
          </option>
        ))}
      </select>
      <div style={{ display: 'flex', gap: 8 }}>
        <button disabled={!email} onClick={() => submit(true)}>Give role</button>
        <button disabled={!email} onClick={() => submit(false)}>Remove role</button>
      </div>
      {msg && <p role="status">{msg}</p>}
    </section>
  );
}
