import type { Group } from '@onemallakhamb/scoring';

export function GroupStatus({ group }: { group: Group }) {
  if (group.phase === 'complete') return <span className="pill pill-final">Final result</span>;
  if (group.phase === 'finals_scoring') return <span className="pill pill-live">Finals</span>;
  if (!group.formatSubmitted) return <span className="pill pill-muted">Not started</span>;
  return <span className="pill pill-live">Live</span>;
}
