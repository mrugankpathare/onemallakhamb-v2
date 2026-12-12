import { getFirestore, type Transaction } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import {
  type Apparatus,
  type AuditAction,
  type Competition,
  type Entry,
  type EntryLike,
  type Group,
  type JudgeFormat,
  type ScoreDoc,
  type Stage,
  federationQualifiers,
  invitationalBestPlayerQualifiers,
} from '@onemallakhamb/scoring';
import type { Claims } from './guards';

const db = () => getFirestore();
const STAGES: Stage[] = ['comp1', 'comp2', 'comp3'];

interface Ctx {
  tx: Transaction;
  compRef: FirebaseFirestore.DocumentReference;
  comp: Competition;
  groupRef: FirebaseFirestore.DocumentReference;
  group: Group;
  uid: string;
  byName: string;
  isAdmin: boolean;
}

/** Run an organiser action on one group in a transaction, with an audit entry. Owner or admin only. */
async function withGroup(
  req: CallableRequest<{ compId: string; groupId: string }>,
  action: AuditAction,
  fn: (c: Ctx) => Promise<Partial<Group> | void>,
) {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const { compId, groupId } = req.data ?? {};
  if (!compId || !groupId) throw new HttpsError('invalid-argument', 'compId and groupId are required.');
  const claims = req.auth.token as Claims;
  const uid = req.auth.uid;
  const byName = (req.auth.token.name as string | undefined) ?? req.auth.token.email ?? uid;
  const compRef = db().doc(`competitions/${compId}`);
  const groupRef = compRef.collection('groups').doc(groupId);

  return db().runTransaction(async (tx) => {
    const [cs, gs] = await Promise.all([tx.get(compRef), tx.get(groupRef)]);
    if (!cs.exists || !gs.exists) throw new HttpsError('not-found', 'Competition or group not found.');
    const comp = cs.data() as Competition;
    const isAdmin = claims.admin === true;
    if (!isAdmin && comp.ownerUid !== uid) throw new HttpsError('permission-denied', 'Only the organiser or an admin can do this.');
    const group = gs.data() as Group;
    const patch = await fn({ tx, compRef, comp, groupRef, group, uid, byName, isAdmin });
    if (patch) tx.update(groupRef, patch as FirebaseFirestore.UpdateData<Group>);
    tx.create(compRef.collection('audit').doc(), {
      action,
      at: Date.now(),
      byUid: uid,
      byName,
      target: groupRef.path,
      before: group,
      after: patch ?? null,
    });
    return { ok: true, ...(patch ?? {}) };
  });
}

async function loadGroupAthletes(c: Ctx): Promise<EntryLike[]> {
  const [entries, scores] = await Promise.all([
    c.tx.get(c.compRef.collection('entries').where('groupId', '==', c.groupRef.id)),
    c.tx.get(c.compRef.collection('scores').where('groupId', '==', c.groupRef.id)),
  ]);
  const map = new Map<string, EntryLike>();
  entries.docs.forEach((d) => {
    const e = d.data() as Entry;
    if (!e.withdrawn) map.set(d.id, { id: d.id, team: e.team, agegroup: e.agegroup, gender: e.gender, scores: {} });
  });
  scores.docs.forEach((d) => {
    const s = d.data() as ScoreDoc;
    const e = map.get(s.entryId);
    if (!e) return;
    e.scores![s.stage] ??= {};
    e.scores![s.stage]![s.apparatus] = s.result;
  });
  return [...map.values()];
}

export const submitJudgeFormat = onCall<{ compId: string; groupId: string; format: JudgeFormat }>((req) =>
  withGroup(req, 'group.format', async ({ group }) => {
    const format = req.data.format;
    if (format !== 'standard' && format !== '3_judge') throw new HttpsError('invalid-argument', 'Unknown judge format.');
    // Changing format after scores exist would silently change results. Require an admin.
    if (group.formatSubmitted && group.judgeFormat !== format) {
      throw new HttpsError('failed-precondition', 'The format is already set. Ask an admin to unlock the group to change it.');
    }
    return { judgeFormat: format, formatSubmitted: true };
  }),
);

/** Lock a stage. Locking qualification (comp1) also picks the qualifiers and opens finals. */
export const lockStage = onCall<{ compId: string; groupId: string; stage: Stage }>((req) =>
  withGroup(req, 'group.lock', async (c) => {
    const stage = req.data.stage;
    if (!STAGES.includes(stage)) throw new HttpsError('invalid-argument', 'Unknown stage.');
    if (c.group.locked[stage]) throw new HttpsError('failed-precondition', 'Already locked.');
    const locked = { ...c.group.locked, [stage]: true };
    if (stage !== 'comp1') {
      const allDone = STAGES.filter((s) => s !== 'comp1' && (s === 'comp2' ? c.comp.settings.runComp2 : c.comp.settings.runComp3)).every((s) => locked[s]);
      return { locked, ...(allDone ? { phase: 'complete' as const } : {}) };
    }

    const athletes = await loadGroupAthletes(c);
    if (c.comp.type === 'federation') {
      const q = federationQualifiers(athletes, c.comp.groupConfigs);
      const anyFinals = c.comp.settings.runComp2 || c.comp.settings.runComp3;
      return {
        locked,
        phase: anyFinals ? ('finals_scoring' as const) : ('complete' as const),
        qualifiers: {
          ...(c.comp.settings.runComp2 ? { comp2_all_round: q.comp2_all_round } : {}),
          ...(c.comp.settings.runComp3 ? { comp3_pole: q.comp3_pole, comp3_rope: q.comp3_rope, comp3_hanging: q.comp3_hanging } : {}),
        },
      };
    }

    // Invitational: top N on this apparatus join the Best Player group for their gender.
    if (c.comp.settings.runComp2 && c.group.apparatus) {
      const entries = await c.tx.get(c.compRef.collection('entries').where('groupId', '==', c.groupRef.id));
      const eligible = new Set(entries.docs.filter((d) => (d.data() as Entry).bestChampionship !== false).map((d) => d.id));
      const ids = invitationalBestPlayerQualifiers(
        athletes.filter((a) => eligible.has(a.id)),
        c.group.apparatus as Apparatus,
        c.comp.settings.bestPlayerCount ?? 1,
      );
      const bpRef = c.compRef.collection('groups').doc(`best-player-${c.group.gender.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
      const bp = await c.tx.get(bpRef);
      if (bp.exists) {
        const cur = (bp.data() as Group).qualifiers.comp2_all_round ?? [];
        c.tx.update(bpRef, { 'qualifiers.comp2_all_round': [...new Set([...cur, ...ids])] });
      }
    }
    return { locked, phase: 'complete' as const };
  }),
);

/** Admin only: reopen a locked stage. Qualifiers are kept; relock recomputes them. */
export const unlockStage = onCall<{ compId: string; groupId: string; stage: Stage }>((req) =>
  withGroup(req, 'group.unlock', async (c) => {
    if (!c.isAdmin) throw new HttpsError('permission-denied', 'Only an admin can unlock.');
    const stage = req.data.stage;
    if (!STAGES.includes(stage)) throw new HttpsError('invalid-argument', 'Unknown stage.');
    return {
      locked: { ...c.group.locked, [stage]: false },
      ...(stage === 'comp1' ? { phase: 'comp1_scoring' as const } : { phase: 'finals_scoring' as const }),
    };
  }),
);

/** Publish a final's results (switches the public leaderboard to that stage). */
export const declareStage = onCall<{ compId: string; groupId: string; stage: 'comp2' | 'comp3' }>((req) =>
  withGroup(req, 'group.declare', async (c) => {
    const stage = req.data.stage;
    if (stage !== 'comp2' && stage !== 'comp3') throw new HttpsError('invalid-argument', 'Only finals can be declared.');
    if (c.group.phase === 'comp1_scoring') throw new HttpsError('failed-precondition', 'Lock qualification first.');
    return { declared: { ...c.group.declared, [stage]: true } };
  }),
);

/** Organiser/admin rank override after a stage is locked. */
export const setRankOverrides = onCall<{ compId: string; groupId: string; stage: Stage; ranks: Record<string, number> }>((req) =>
  withGroup(req, 'group.rankOverride', async (c) => {
    const { stage, ranks } = req.data;
    if (!STAGES.includes(stage)) throw new HttpsError('invalid-argument', 'Unknown stage.');
    if (!c.group.locked[stage]) throw new HttpsError('failed-precondition', 'Ranks can only be overridden after the stage is locked.');
    const clean = Object.fromEntries(Object.entries(ranks ?? {}).filter(([, r]) => Number.isInteger(r) && r >= 1 && r <= 1000));
    return { rankOverrides: { ...(c.group.rankOverrides ?? {}), [stage]: clean } };
  }),
);

/** Assign scorers by email; they must have signed in once. */
export const setScorers = onCall<{ compId: string; groupId: string; emails: string[] }>((req) =>
  withGroup(req, 'group.scorers', async () => {
    const { getAuth } = await import('firebase-admin/auth');
    const emails = [...new Set((req.data.emails ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean))];
    const uids: string[] = [];
    const missing: string[] = [];
    for (const email of emails) {
      try {
        uids.push((await getAuth().getUserByEmail(email)).uid);
      } catch {
        missing.push(email);
      }
    }
    if (missing.length) throw new HttpsError('failed-precondition', `These people need to sign in once before they can be assigned: ${missing.join(', ')}`);
    return { scorerUids: uids };
  }),
);
