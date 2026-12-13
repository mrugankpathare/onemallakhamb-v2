import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { collection, doc, orderBy, query } from 'firebase/firestore';
import type { Competition as Comp, Group } from '@onemallakhamb/scoring';
import { db } from '../lib/firebase';
import { useAuth } from '../lib/auth';
import { useLiveDoc, useLiveQuery } from '../lib/useLive';
import { dateRange } from '../lib/dates';
import { GroupStatus } from '../lib/groupStatus';
import { updateCompetition } from '../lib/actions';

const LEVEL = { district: 'District', state: 'State', national: 'National' } as const;

export function Competition() {
  const { compId = '' } = useParams();
  const { user, claims } = useAuth();
  const ref = useMemo(() => doc(db, 'competitions', compId), [compId]);
  const groupsQ = useMemo(() => query(collection(db, 'competitions', compId, 'groups'), orderBy('order')), [compId]);
  const comp = useLiveDoc<Comp>(ref);
  const groups = useLiveQuery<Group>(groupsQ);
  const [msg, setMsg] = useState('');

  if (comp.loading) return <p className="lede">Loading…</p>;
  if (!comp.data) return <p className="empty">This competition doesn't exist or hasn't been published.</p>;
  const c = comp.data;
  const isOrganiser = !!user && (claims.admin === true || c.ownerUid === user.uid);

  const toggle = async (patch: Parameters<typeof updateCompetition>[1]) => {
    setMsg('');
    try {
      await updateCompetition(compId, patch);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <>
      <section className="hero">
        <div className="hero-pole" aria-hidden="true" />
        <div>
          <h1>{c.name}</h1>
          <div className="hero-facts">
            <span>
              <strong>{dateRange(c.startDate, c.endDate)}</strong>
            </span>
            {c.venue && <span>{c.venue}</span>}
            {c.organizer && <span>Hosted by {c.organizer}</span>}
            {c.level && <span>{LEVEL[c.level]} level</span>}
          </div>
          <div className="btn-row">
            {c.registration.open && (
              <Link className="btn" to={`/c/${compId}/register`}>
                Register a team
              </Link>
            )}
            {isOrganiser && (
              <>
                <button className="btn btn-quiet" onClick={() => toggle({ published: !c.published })}>
                  {c.published ? 'Unpublish' : 'Publish'}
                </button>
                <button className="btn btn-quiet" onClick={() => toggle({ registration: { ...c.registration, open: !c.registration.open } })}>
                  {c.registration.open ? 'Close registration' : 'Open registration'}
                </button>
              </>
            )}
          </div>
          {isOrganiser && !c.published && <p className="notice" style={{ marginTop: 12 }}>Only you and admins can see this competition until you publish it.</p>}
          {msg && <p className="notice notice-error" style={{ marginTop: 12 }}>{msg}</p>}
        </div>
      </section>

      <section className="section">
        <h2>Age groups</h2>
        {groups.data.length === 0 ? (
          <p className="empty">No age groups yet.</p>
        ) : (
          <div className="group-list">
            {groups.data.map((g) => {
              const canScore = !!user && (isOrganiser || g.scorerUids.includes(user.uid));
              return (
                <div className="group-row" key={g.id}>
                  <Link className="group-name" to={`/c/${compId}/${g.id}`}>
                    {g.label}
                  </Link>
                  <GroupStatus group={g} />
                  <Link className="btn btn-quiet btn-small" to={`/c/${compId}/${g.id}`}>
                    Standings
                  </Link>
                  {canScore && (
                    <Link className="btn btn-small" to={`/c/${compId}/${g.id}/score`}>
                      Score
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
