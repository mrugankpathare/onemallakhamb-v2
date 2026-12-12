import { Link, Outlet } from 'react-router-dom';

export function Layout() {
  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 960, margin: '0 auto', padding: 16 }}>
      <header style={{ display: 'flex', gap: 16, alignItems: 'baseline', marginBottom: 24 }}>
        <Link to="/" style={{ fontWeight: 800, fontSize: 20, textDecoration: 'none', color: 'inherit' }}>
          OneMallakhamb
        </Link>
        <nav style={{ display: 'flex', gap: 12 }}>
          <Link to="/profile">Profile</Link>
          <Link to="/admin">Admin</Link>
        </nav>
      </header>
      <Outlet />
    </div>
  );
}
