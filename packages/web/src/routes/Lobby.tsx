import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { collection, orderBy, query, where } from 'firebase/firestore';
import type { Competition } from '@onemallakhamb/scoring';
import { db } from '../lib/firebase';
import { useLiveQuery } from '../lib/useLive';

export function Lobby() {
  const q = useMemo(
    () => query(collection(db, 'competitions'), where('published', '==', true), where('archived', '==', false), orderBy('startDate', 'desc')),
    [],
  );
  const { data, loading, error } = useLiveQuery<Competition>(q);

  if (loading) return <p>Loading competitions…</p>;
  if (error) return <p role="alert">Couldn't load competitions: {error.message}</p>;
  if (data.length === 0) return <p>No published competitions yet.</p>;

  return (
    <section>
      <h1>Competitions</h1>
      <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 12 }}>
        {data.map((c) => (
          <li key={c.id} style={{ border: '1px solid #ddd', borderRadius: 8, padding: 12 }}>
            <Link to={`/c/${c.id}`} style={{ fontWeight: 700 }}>
              {c.name}
            </Link>
            <div style={{ color: '#666', fontSize: 14 }}>
              {c.organizer} · {c.startDate}
              {c.endDate !== c.startDate ? ` to ${c.endDate}` : ''}
              {c.venue ? ` · ${c.venue}` : ''}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
