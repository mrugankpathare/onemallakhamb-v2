import { Link, NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../lib/auth';

export function Layout() {
  const { user, claims, signIn, signOut } = useAuth();
  const canCreate = claims.admin || claims.state_admin || claims.organizer;
  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="wordmark" aria-label="OneMallakhamb home">
            <span className="pole-mark" aria-hidden="true" />
            OneMallakhamb
          </Link>
          <nav className="topnav" aria-label="Main">
            {canCreate && (
              <NavLink to="/new" className="hide-sm">
                New competition
              </NavLink>
            )}
            {claims.admin && <NavLink to="/admin">Admin</NavLink>}
            {user ? <button onClick={signOut}>Sign out</button> : <button onClick={signIn}>Sign in</button>}
          </nav>
        </div>
      </header>
      <main className="page">
        <Outlet />
      </main>
    </>
  );
}
