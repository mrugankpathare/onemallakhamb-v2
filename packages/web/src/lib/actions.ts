/**
 * Every write the app makes. There are no server functions (free Spark plan): each action
 * writes in a batch or transaction together with its audit entry, and firestore.rules
 * decides whether it is allowed. Friendly checks here only give clearer messages first.
 */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
  type DocumentReference,
  type Transaction,
  type WriteBatch,
} from 'firebase/firestore';
import {
  type Apparatus,
  type AuditAction,
  type AuditKind,
  type Competition,
  type Entry,
  type EntryLike,
  type Group,
  type GroupConfig,
  type JudgeFormat,
  type Role,
  type Roles,
  type ScoreDoc,
  type ScoreInputs,
  type Stage,
  ageGroupLabel,
  federationQualifiers,
  invitationalBestPlayerQualifiers,
  isHangingEligible,
  scoreId,
  scoreResult,
  scoreSaveRefusal,
  toMillis,
} from '@onemallakhamb/scoring';
import { auth, db } from './firebase';

export class ActionError extends Error {
  constructor(
    message: string,
    public details?: { conflict?: boolean; current?: ScoreDoc },
  ) {
    super(message);
  }
}

function me() {
  const u = auth.currentUser;
  if (!u) throw new ActionError('Sign in first.');
  return { uid: u.uid, name: u.displayName ?? u.email ?? u.uid };
}

const compRef = (c: string) => doc(db, 'competitions', c);
const sub = (c: string, coll: string, id?: string) => (id ? doc(db, 'competitions', c, coll, id) : doc(collection(db, 'competitions', c, coll)));
const clean = <T extends object>(o: T): T => JSON.parse(JSON.stringify(o)); // drop undefined

/** Add an audit entry to a batch or transaction; returns its id for the target's auditId. */
function audit(w: WriteBatch | Transaction, c: string, kind: AuditKind, docId: string, action: AuditAction, before: unknown, after: unknown): string {
  const ref = sub(c, 'audit');
  const { uid, name } = me();
  (w as WriteBatch).set(ref, { action, kind, docId, at: serverTimestamp(), byUid: uid, byName: name, before: clean({ v: before ?? null }).v, after: clean({ v: after ?? null }).v });
  return ref.id;
}

/** Turn Firestore's permission errors into something a person can act on. */
function friendly(e: unknown, fallback: string): never {
  const code = (e as { code?: string }).code;
  if (e instanceof ActionError) throw e;
  if (code === 'permission-denied') throw new ActionError(fallback);
  if (code === 'unavailable') throw new ActionError('You are offline. Try again when connected.');
  throw e;
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const APP_NAMES: Record<Apparatus, string> = { P: 'Pole', R: 'Rope', H: 'Hanging' };

/* ---------------- accounts ---------------- */

/** Called after sign-in so organisers can assign this person as a scorer by email. */
export async function registerUserLookup() {
  const u = auth.currentUser;
  if (!u?.email) return;
  const { setDoc } = await import('firebase/firestore');
  await setDoc(doc(db, 'userByEmail', u.email.toLowerCase()), { uid: u.uid, name: u.displayName ?? '' });
}

export async function loadRoles(uid: string): Promise<Roles> {
  const s = await getDoc(doc(db, 'roles', uid)).catch(() => null);
  return (s?.data() as Roles | undefined) ?? {};
}

export async function setRole(email: string, role: Role, enabled: boolean) {
  const look = await getDoc(doc(db, 'userByEmail', email.trim().toLowerCase()));
  if (!look.exists()) throw new ActionError('That person needs to sign in once first.');
  const target = (look.data() as { uid: string }).uid;
  const cur = (await getDoc(doc(db, 'roles', target))).data() ?? {};
  const { setDoc } = await import('firebase/firestore');
  await setDoc(doc(db, 'roles', target), { ...cur, [role]: enabled, email: email.trim().toLowerCase(), updatedBy: me().uid }).catch((e) =>
    friendly(e, 'Only admins can change roles.'),
  );
}

/* ---------------- competitions ---------------- */

export function groupsForSetup(type: Competition['type'], configs: GroupConfig[], runBestPlayer: boolean): Record<string, Omit<Group, 'auditId'>> {
  const base = (label: string, agegroup: string, gender: string, order: number): Group => ({
    label,
    agegroup,
    gender,
    order,
    phase: 'comp1_scoring',
    judgeFormat: 'standard',
    formatSubmitted: false,
    locked: {},
    declared: {},
    qualifiers: {},
    scorerUids: [],
  });
  const out: Record<string, Group> = {};
  let order = 0;
  for (const g of configs) {
    const age = ageGroupLabel(g);
    if (type === 'invitational') {
      for (const app of ['P', 'R', 'H'] as Apparatus[]) {
        if (!g[app.toLowerCase() as 'p' | 'r' | 'h']) continue;
        const label = `${age} / ${g.gender} / ${APP_NAMES[app]}`;
        out[slug(label)] = { ...base(label, age, g.gender, order++), apparatus: app };
      }
    } else {
      const label = `${age} / ${g.gender}`;
      out[slug(label)] = base(label, age, g.gender, order++);
    }
  }
  if (type === 'invitational' && runBestPlayer) {
    for (const gender of new Set(configs.map((c) => c.gender))) {
      const label = `Best Player - ${gender}`;
      out[slug(label)] = { ...base(label, '', gender, order++), phase: 'finals_scoring', declared: { comp2: true }, qualifiers: { comp2_all_round: [] } };
    }
  }
  return out;
}

export type NewCompetition = Omit<Competition, 'ownerUid' | 'createdAt' | 'published' | 'archived' | 'registration' | 'auditId'>;

export async function createCompetition(d: NewCompetition): Promise<string> {
  const { uid } = me();
  if (!d.name?.trim() || !d.startDate || !d.groupConfigs?.length) throw new ActionError('Name, start date and at least one age group are required.');
  const ref = doc(collection(db, 'competitions'));
  const b = writeBatch(db);
  const comp = clean({
    ...d,
    name: d.name.trim(),
    endDate: d.endDate || d.startDate,
    timeZone: d.timeZone || 'Asia/Kolkata',
    settings: { ...d.settings, runComp3: d.type === 'invitational' ? false : d.settings.runComp3 },
    published: false,
    archived: false,
    registration: { open: false, additionsOnly: false },
    ownerUid: uid,
  });
  const auditId = audit(b, ref.id, 'competition', ref.id, 'competition.create', null, comp);
  b.set(ref, { ...comp, createdAt: serverTimestamp(), auditId });
  for (const [id, g] of Object.entries(groupsForSetup(comp.type, comp.groupConfigs, comp.settings.runComp2))) b.set(sub(ref.id, 'groups', id), g);
  await b.commit().catch((e) => friendly(e, 'Ask an admin to give you organiser access.'));
  return ref.id;
}

type CompPatch = Partial<Pick<Competition, 'name' | 'organizer' | 'venue' | 'startDate' | 'endDate' | 'published' | 'archived' | 'registration' | 'imagePath'>>;

export async function updateCompetition(c: string, patch: CompPatch) {
  const before = (await getDoc(compRef(c))).data() as Competition | undefined;
  if (!before) throw new ActionError('Competition not found.');
  const b = writeBatch(db);
  const auditId = audit(b, c, 'competition', c, 'competition.update', Object.fromEntries(Object.keys(patch).map((k) => [k, (before as never)[k] ?? null])), patch);
  b.update(compRef(c), { ...clean(patch), auditId });
  await b.commit().catch((e) => friendly(e, 'Only the organiser or an admin can change this competition.'));
}

/* ---------------- registration ---------------- */

export interface RegistrationRow {
  entryId?: string;
  athleteName: string;
  agegroup: string;
  gender: string;
  apparatus?: Apparatus;
  bestChampionship?: boolean;
  withdrawn?: boolean;
}

export async function registerTeam(c: string, team: string, rows: RegistrationRow[]) {
  const { uid } = me();
  team = team.trim();
  const comp = (await getDoc(compRef(c)).catch(() => null))?.data() as Competition | undefined;
  if (!comp) throw new ActionError('This competition is not open for registration.');
  const groups = await getDocs(collection(db, 'competitions', c, 'groups'));
  const byLabel = new Map(groups.docs.map((d) => [(d.data() as Group).label.toLowerCase(), d.id]));
  const existing = await getDocs(query(collection(db, 'competitions', c, 'entries'), where('team', '==', team)));
  const counts = new Map<string, number>();
  existing.docs.forEach((d) => {
    const e = d.data() as Entry;
    if (!e.withdrawn) counts.set(e.groupId, (counts.get(e.groupId) ?? 0) + 1);
  });

  const b = writeBatch(db);
  const results: { entryId: string; action: 'created' | 'updated' }[] = [];
  for (const r of rows) {
    const label = comp.type === 'invitational' ? `${r.agegroup} / ${r.gender} / ${APP_NAMES[r.apparatus ?? 'P']}` : `${r.agegroup} / ${r.gender}`;
    const groupId = byLabel.get(label.toLowerCase());
    if (!groupId) throw new ActionError(`There is no group "${label}" in this competition.`);
    const fields = clean({ athleteName: r.athleteName.trim(), agegroup: r.agegroup, gender: r.gender, groupId, withdrawn: !!r.withdrawn, apparatus: r.apparatus, bestChampionship: r.bestChampionship });
    if (r.entryId) {
      const prev = existing.docs.find((d) => d.id === r.entryId)?.data();
      if (!prev) throw new ActionError(`${r.athleteName} is not registered for ${team}.`);
      const auditId = audit(b, c, 'entries', r.entryId, 'entry.update', prev, fields);
      b.update(sub(c, 'entries', r.entryId), { ...fields, auditId });
      results.push({ entryId: r.entryId, action: 'updated' });
    } else {
      const n = (counts.get(groupId) ?? 0) + 1;
      if (n > comp.settings.teamSize) throw new ActionError(`${team} already has ${comp.settings.teamSize} athletes in ${label}.`);
      counts.set(groupId, n);
      const ref = sub(c, 'entries');
      const auditId = audit(b, c, 'entries', ref.id, 'entry.create', null, { ...fields, team });
      b.set(ref, { ...fields, team, createdByUid: uid, createdAt: serverTimestamp(), auditId });
      results.push({ entryId: ref.id, action: 'created' });
    }
  }
  await b.commit().catch((e) =>
    friendly(
      e,
      !comp.registration.open
        ? 'Registration is closed.'
        : comp.registration.additionsOnly
          ? 'Scoring has started, so registered athletes can no longer be changed. You can still add new ones.'
          : 'You can only change athletes your account registered.',
    ),
  );
  return results;
}

/* ---------------- organiser actions on a group ---------------- */

async function updateGroup(c: string, g: string, action: AuditAction, make: (tx: Transaction, group: Group, comp: Competition) => Promise<Partial<Group>>, denied: string) {
  return runTransaction(db, async (tx) => {
    const [cs, gs] = await Promise.all([tx.get(compRef(c)), tx.get(sub(c, 'groups', g))]);
    if (!cs.exists() || !gs.exists()) throw new ActionError('Competition or group not found.');
    const group = gs.data() as Group;
    const patch = await make(tx, group, cs.data() as Competition);
    const auditId = audit(tx, c, 'groups', g, action, group, patch);
    tx.update(sub(c, 'groups', g), { ...clean(patch), auditId });
    return patch;
  }).catch((e) => friendly(e, denied));
}

export async function submitJudgeFormat(c: string, g: string, format: JudgeFormat) {
  await updateGroup(
    c,
    g,
    'group.format',
    async (tx, group, comp) => {
      if (group.formatSubmitted && group.judgeFormat !== format) throw new ActionError('The format is already set. Ask an admin to change it.');
      // Scoring is about to start: from now on registration only allows additions.
      if (!comp.registration.additionsOnly) {
        const auditId = audit(tx, c, 'competition', c, 'competition.update', { registration: comp.registration }, { registration: { ...comp.registration, additionsOnly: true } });
        tx.update(compRef(c), { 'registration.additionsOnly': true, auditId });
      }
      return { judgeFormat: format, formatSubmitted: true };
    },
    'Only the organiser or an admin can set the judge format.',
  );
}

async function groupAthletes(c: string, g: string): Promise<(EntryLike & { bestChampionship?: boolean })[]> {
  const [entries, scores] = await Promise.all([
    getDocs(query(collection(db, 'competitions', c, 'entries'), where('groupId', '==', g))),
    getDocs(query(collection(db, 'competitions', c, 'scores'), where('groupId', '==', g))),
  ]);
  const map = new Map<string, EntryLike & { bestChampionship?: boolean }>();
  entries.docs.forEach((d) => {
    const e = d.data() as Entry;
    if (!e.withdrawn) map.set(d.id, { id: d.id, team: e.team, agegroup: e.agegroup, gender: e.gender, bestChampionship: e.bestChampionship, scores: {} });
  });
  scores.docs.forEach((d) => {
    const s = d.data() as ScoreDoc;
    const e = map.get(s.entryId);
    if (!e) return;
    e.scores![s.stage] ??= {};
    e.scores![s.stage]![s.apparatus] = scoreResult(s);
  });
  return [...map.values()];
}

/** Lock a stage. Locking qualification also picks the qualifiers and opens the finals. */
export async function lockStage(c: string, g: string, stage: Stage) {
  const athletes = stage === 'comp1' ? await groupAthletes(c, g) : [];
  await updateGroup(
    c,
    g,
    'group.lock',
    async (tx, group, comp) => {
      if (group.locked[stage]) throw new ActionError('Already locked.');
      const locked = { ...group.locked, [stage]: true };
      if (stage !== 'comp1') {
        const stages: Stage[] = [...(comp.settings.runComp2 ? (['comp2'] as Stage[]) : []), ...(comp.settings.runComp3 ? (['comp3'] as Stage[]) : [])];
        return { locked, ...(stages.every((s) => locked[s]) ? { phase: 'complete' as const } : {}) };
      }
      if (comp.type === 'federation') {
        const q = federationQualifiers(athletes, comp.groupConfigs);
        const anyFinals = comp.settings.runComp2 || comp.settings.runComp3;
        return {
          locked,
          phase: anyFinals ? ('finals_scoring' as const) : ('complete' as const),
          qualifiers: {
            ...(comp.settings.runComp2 ? { comp2_all_round: q.comp2_all_round } : {}),
            ...(comp.settings.runComp3 ? { comp3_pole: q.comp3_pole, comp3_rope: q.comp3_rope, comp3_hanging: q.comp3_hanging } : {}),
          },
        };
      }
      if (comp.settings.runComp2 && group.apparatus) {
        const ids = invitationalBestPlayerQualifiers(
          athletes.filter((a) => a.bestChampionship !== false),
          group.apparatus,
          comp.settings.bestPlayerCount ?? 1,
        );
        const bpId = slug(`Best Player - ${group.gender}`);
        const bp = await tx.get(sub(c, 'groups', bpId));
        if (bp.exists()) {
          const cur = bp.data() as Group;
          const next = [...new Set([...(cur.qualifiers.comp2_all_round ?? []), ...ids])];
          const auditId = audit(tx, c, 'groups', bpId, 'group.declare', cur.qualifiers, { comp2_all_round: next });
          tx.update(sub(c, 'groups', bpId), { 'qualifiers.comp2_all_round': next, auditId });
        }
      }
      return { locked, phase: 'complete' as const };
    },
    'Only the organiser or an admin can lock a group.',
  );
}

export async function unlockStage(c: string, g: string, stage: Stage) {
  await updateGroup(
    c,
    g,
    'group.unlock',
    async (_tx, group) => ({ locked: { ...group.locked, [stage]: false }, phase: stage === 'comp1' ? 'comp1_scoring' : 'finals_scoring' }),
    'Only an admin can unlock.',
  );
}

export async function declareStage(c: string, g: string, stage: 'comp2' | 'comp3') {
  await updateGroup(
    c,
    g,
    'group.declare',
    async (_tx, group) => {
      if (group.phase === 'comp1_scoring') throw new ActionError('Lock qualification first.');
      return { declared: { ...group.declared, [stage]: true } };
    },
    'Only the organiser or an admin can declare results.',
  );
}

export async function setRankOverrides(c: string, g: string, stage: Stage, ranks: Record<string, number>) {
  await updateGroup(
    c,
    g,
    'group.rankOverride',
    async (_tx, group) => {
      if (!group.locked[stage]) throw new ActionError('Ranks can only be changed after the stage is locked.');
      return { rankOverrides: { ...(group.rankOverrides ?? {}), [stage]: ranks } };
    },
    'Only the organiser or an admin can change ranks.',
  );
}

export async function setScorers(c: string, g: string, emails: string[]) {
  const uids: string[] = [];
  const missing: string[] = [];
  for (const email of [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))]) {
    const s = await getDoc(doc(db, 'userByEmail', email));
    if (s.exists()) uids.push((s.data() as { uid: string }).uid);
    else missing.push(email);
  }
  if (missing.length) throw new ActionError(`These people need to sign in once before they can be assigned: ${missing.join(', ')}`);
  await updateGroup(c, g, 'group.scorers', async () => ({ scorerUids: uids }), 'Only the organiser or an admin can assign scorers.');
}

/* ---------------- scores ---------------- */

export interface SaveScore {
  compId: string;
  entryId: string;
  stage: Stage;
  apparatus: Apparatus;
  inputs: ScoreInputs;
  /** Version the scorer was looking at (0 = new). */
  baseVersion: number;
  /** Scorer saw the conflict warning and chose to overwrite. */
  force?: boolean;
}

export async function saveScore(p: SaveScore, roles: Roles): Promise<{ version: number }> {
  const { uid, name } = me();
  const c = p.compId;
  return runTransaction(db, async (tx) => {
    const entrySnap = await tx.get(sub(c, 'entries', p.entryId));
    if (!entrySnap.exists()) throw new ActionError('Athlete not found.');
    const entry = entrySnap.data() as Entry;
    // Invitational Best Player (comp2) scores belong to the Best Player group.
    let groupId = entry.groupId;
    const [compSnap, firstGroup] = await Promise.all([tx.get(compRef(c)), tx.get(sub(c, 'groups', groupId))]);
    const comp = compSnap.data() as Competition;
    let group = firstGroup.data() as Group;
    if (comp.type === 'invitational' && p.stage === 'comp2') {
      groupId = slug(`Best Player - ${entry.gender}`);
      group = (await tx.get(sub(c, 'groups', groupId))).data() as Group;
    }
    const ref = sub(c, 'scores', scoreId(p.entryId, p.stage, p.apparatus)) as DocumentReference;
    const cur = await tx.get(ref);
    const existing = cur.exists() ? (cur.data() as ScoreDoc) : undefined;

    const quals =
      p.stage === 'comp2'
        ? group.qualifiers.comp2_all_round
        : p.stage === 'comp3'
          ? group.qualifiers[({ P: 'comp3_pole', R: 'comp3_rope', H: 'comp3_hanging' } as const)[p.apparatus]]
          : undefined;
    const refusal = scoreSaveRefusal({ uid, claims: roles, ownerUid: comp.ownerUid, group, stage: p.stage, isQualified: p.stage === 'comp1' || (quals ?? []).includes(p.entryId) });
    if (refusal) throw new ActionError(refusal);
    if (p.apparatus === 'H' && !isHangingEligible(entry, comp.groupConfigs)) throw new ActionError('Hanging is not part of this group.');

    const version = existing?.version ?? 0;
    if (version !== p.baseVersion && !p.force) {
      const secs = Math.max(0, Math.round((Date.now() - toMillis(existing?.updatedAt)) / 1000));
      throw new ActionError(`${existing?.updatedByName ?? 'Someone'} changed this score ${secs} s ago.`, { conflict: true, current: existing });
    }
    const inputs = clean(p.inputs);
    const auditId = audit(tx, c, 'scores', ref.id, existing ? 'score.update' : 'score.create', existing ? { inputs: existing.inputs, format: existing.format } : null, { inputs, format: group.judgeFormat });
    tx.set(ref, {
      entryId: p.entryId,
      groupId,
      stage: p.stage,
      apparatus: p.apparatus,
      format: group.judgeFormat,
      inputs,
      version: version + 1,
      updatedAt: serverTimestamp(),
      updatedByUid: uid,
      updatedByName: name,
      auditId,
    });
    return { version: version + 1 };
  }).catch((e) => friendly(e, 'This score could not be saved. The group may be locked, or you may not be assigned to it.'));
}
