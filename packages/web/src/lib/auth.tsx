import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { GoogleAuthProvider, onIdTokenChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import type { Roles } from '@onemallakhamb/scoring';
import { auth } from './firebase';
import { loadRoles, registerUserLookup } from './actions';

interface AuthState {
  user: User | null;
  /** admin / state_admin / organizer, from roles/{uid}. */
  claims: Roles;
  loading: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [claims, setClaims] = useState<Roles>({});
  const [loading, setLoading] = useState(true);

  useEffect(
    () =>
      onIdTokenChanged(auth, async (u) => {
        setUser(u);
        if (u) void registerUserLookup().catch(() => undefined);
        setClaims(u ? await loadRoles(u.uid) : {});
        setLoading(false);
      }),
    [],
  );

  return (
    <Ctx.Provider
      value={{
        user,
        claims,
        loading,
        signIn: async () => {
          await signInWithPopup(auth, new GoogleAuthProvider());
        },
        signOut: () => signOut(auth),
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
