import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { collection, doc, orderBy, query } from 'firebase/firestore';
import type { Competition as Comp, Group } from '@onemallakhamb/scoring';
import { db } from '../lib/firebase';
import { useLiveDoc, useLiveQuery } from '../lib/useLive';

export function Competition() {
  const { compId = '' } = useParams();
  const ref = useMemo(() => doc(db, 'competitions', compId), [compId]);
  const groupsQ = useMemo(() => query(collection(db, 'competitions', compId, 'groups'), orderBy('order')), [compId]);
  const comp = useLiveDoc<Comp>(ref);
  const groups = useLiveQuery<Group>(groupsQ);

  if (comp.loading) return <p>Loading…</p>;
  if (!comp.data) return <p>Competition not found.</p>;

  return (
    <section>
      <h1>{comp.data.name}</h1>
      <p style={{ color: '#666' }}>{comp.data.organizer}</p>
      {comp.data.registration.open && <p><Link to={`/c/${compId}/register`}>Register a team</Link></p>}
      <h2>Groups</h2>
      <ul>
        {groups.data.map((g) => (
          <li key={g.id}>
            <Link to={`/c/${compId}/${g.id}`}>{g.label}</Link>{' '}
            <Link to={`/c/${compId}/${g.id}/score`}>score</Link>{' '}
            <small>{g.phase === 'comp1_scoring' ? 'Live' : g.phase === 'complete' ? 'Final' : 'Finals'}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}
