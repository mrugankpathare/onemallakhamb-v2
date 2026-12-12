import { useEffect, useState } from 'react';
import { onSnapshot, type DocumentReference, type Query } from 'firebase/firestore';

/** Live list from a Firestore query. Only changed documents are sent by Firestore. */
export function useLiveQuery<T>(q: Query | null): { data: (T & { id: string })[]; loading: boolean; error?: Error } {
  const [state, setState] = useState<{ data: (T & { id: string })[]; loading: boolean; error?: Error }>({ data: [], loading: true });
  useEffect(() => {
    if (!q) return;
    return onSnapshot(
      q,
      (snap) => setState({ data: snap.docs.map((d) => ({ id: d.id, ...(d.data() as T) })), loading: false }),
      (error) => setState({ data: [], loading: false, error }),
    );
  }, [q]);
  return state;
}

export function useLiveDoc<T>(ref: DocumentReference | null): { data: (T & { id: string }) | null; loading: boolean } {
  const [state, setState] = useState<{ data: (T & { id: string }) | null; loading: boolean }>({ data: null, loading: true });
  useEffect(() => {
    if (!ref) return;
    return onSnapshot(ref, (d) => setState({ data: d.exists() ? { id: d.id, ...(d.data() as T) } : null, loading: false }));
  }, [ref]);
  return state;
}
