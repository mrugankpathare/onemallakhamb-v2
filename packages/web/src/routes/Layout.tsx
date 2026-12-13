import { Link, Outlet } from 'react-router-dom';
import { useAuth } from '../lib/auth';

export function Layout() {
  const { user, signIn, signOut } = useAuth();
  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 960, margin: '0 auto', padding: 16 }}>
      <header style={{ display: 'flex', gap: 16, alignItems: 'baseline', marginBottom: 24 }}>
        <Link to="/" style={{ fontWeight: 800, fontSize: 20, textDecoration: 'none', color: 'inherit' }}>
          OneMallakhamb
        </Link>
        <nav style={{ display: 'flex', gap: 12 }}>
          <Link to="/new">New competition</Link>
          <Link to="/profile">Profile</Link>
          <Link to="/admin">Admin</Link>
          {user ? <button onClick={signOut}>Sign out</button> : <button onClick={signIn}>Sign in</button>}
        </nav>
      </header>
      <Outlet />
    </div>
  );
}
