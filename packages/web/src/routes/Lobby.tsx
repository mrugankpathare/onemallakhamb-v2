import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, orderBy, query, where } from 'firebase/firestore';
import type { Competition } from '@onemallakhamb/scoring';
import { db } from '../lib/firebase';
import { useLiveQuery } from '../lib/useLive';
import { competitionStatus, dayOf, monthOf } from '../lib/dates';

const STATUS = {
  live: { cls: 'pill pill-live', text: 'Live today' },
  upcoming: { cls: 'pill', text: 'Upcoming' },
  finished: { cls: 'pill pill-muted', text: 'Finished' },
} as const;

export function Lobby() {
  const q = useMemo(
    () => query(collection(db, 'competitions'), where('published', '==', true), where('archived', '==', false), orderBy('startDate', 'desc')),
    [],
  );
  const { data, loading, error } = useLiveQuery<Competition>(q);
  const [search, setSearch] = useState('');
  const shown = data.filter((c) => `${c.name} ${c.organizer} ${c.venue ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Competitions</h1>
          <p className="lede">Live scores and results from mallakhamb meets.</p>
        </div>
        {data.length > 4 && (
          <label className="field" style={{ minWidth: 240 }}>
            <span className="sr-only">Search</span>
            <input type="search" placeholder="Search by name, organiser or venue" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
        )}
      </div>

      {loading ? (
        <p className="lede">Loading competitions…</p>
      ) : error ? (
        <p className="notice notice-error">Couldn't load competitions. Check your connection and reload.</p>
      ) : shown.length === 0 ? (
        <p className="empty">{search ? 'No competitions match that search.' : 'No competitions have been published yet.'}</p>
      ) : (
        <ul className="comp-list">
          {shown.map((c) => {
            const s = STATUS[competitionStatus(c.startDate, c.endDate, c.timeZone)];
            return (
              <li key={c.id}>
                <Link to={`/c/${c.id}`} className="comp-row">
                  <span className="date-block" aria-hidden="true">
                    <span className="day">{dayOf(c.startDate)}</span>
                    <span className="month">{monthOf(c.startDate)}</span>
                  </span>
                  <span>
                    <span className="comp-name">{c.name}</span>
                    <br />
                    <span className="comp-meta">{[c.organizer, c.venue].filter(Boolean).join(', ')}</span>
                  </span>
                  <span className={s.cls}>{s.text}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
