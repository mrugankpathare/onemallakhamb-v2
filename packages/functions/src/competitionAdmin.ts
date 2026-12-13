import { randomBytes, scryptSync } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  type Apparatus,
  type Competition,
  type Entry,
  type Group,
  type GroupConfig,
  type Role,
  ageGroupLabel,
} from '@onemallakhamb/scoring';
import type { Claims } from './guards';

const db = () => getFirestore();
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const APP_NAMES: Record<Apparatus, string> = { P: 'Pole', R: 'Rope', H: 'Hanging' };

export const hashPasscode = (p: string) => {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(p, salt, 32).toString('hex')}`;
};

/** Build the group documents for a new competition, as the old setup screen did. */
export function groupsForSetup(type: Competition['type'], configs: GroupConfig[], runBestPlayer: boolean): Record<string, Group> {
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
      out[slug(label)] = {
        ...base(label, '', gender, order++),
        phase: 'finals_scoring',
        declared: { comp2: true },
        qualifiers: { comp2_all_round: [] },
      };
    }
  }
  return out;
}

type NewCompetition = Omit<Competition, 'ownerUid' | 'createdAt' | 'published' | 'archived' | 'registration'> & { passcode?: string };

export const createCompetition = onCall<NewCompetition>(async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const claims = req.auth.token as Claims;
  if (!claims.admin && !claims.state_admin && !claims.organizer) {
    throw new HttpsError('permission-denied', 'Ask an admin to give you organiser access.');
  }
  const d = req.data;
  if (!d?.name?.trim() || !d.startDate || !Array.isArray(d.groupConfigs) || d.groupConfigs.length === 0) {
    throw new HttpsError('invalid-argument', 'Name, start date and at least one age group are required.');
  }
  const comp: Competition = {
    name: d.name.trim(),
    organizer: d.organizer?.trim() ?? '',
    type: d.type === 'invitational' ? 'invitational' : 'federation',
    startDate: d.startDate,
    endDate: d.endDate || d.startDate,
    timeZone: d.timeZone || 'Asia/Kolkata',
    ...(d.venue ? { venue: d.venue } : {}),
    ...(d.level ? { level: d.level } : {}),
    ...(d.state ? { state: d.state } : {}),
    published: false,
    archived: false,
    settings: {
      runComp2: !!d.settings?.runComp2,
      runComp3: d.type === 'invitational' ? false : !!d.settings?.runComp3,
      teamCount: d.settings?.teamCount || 5,
      teamSize: d.settings?.teamSize || 6,
      overallChampionship: !!d.settings?.overallChampionship,
      ...(d.settings?.bestPlayerCount ? { bestPlayerCount: d.settings.bestPlayerCount } : {}),
    },
    groupConfigs: d.groupConfigs,
    registration: { open: false, additionsOnly: false },
    ownerUid: req.auth.uid,
    createdAt: Date.now(),
  };
  const ref = db().collection('competitions').doc();
  const batch = db().batch();
  batch.set(ref, comp);
  for (const [id, g] of Object.entries(groupsForSetup(comp.type, comp.groupConfigs, comp.settings.runComp2))) {
    batch.set(ref.collection('groups').doc(id), g);
  }
  if (d.passcode) batch.set(ref.collection('private').doc('config'), { passcodeHash: hashPasscode(d.passcode) });
  batch.set(ref.collection('audit').doc(), { action: 'competition.update', at: Date.now(), byUid: req.auth.uid, byName: req.auth.token.email ?? '', target: ref.path, after: { created: true } });
  await batch.commit();
  return { compId: ref.id };
});

/** Publish/unpublish, archive, open/close registration, edit basic details. Owner or admin. */
export const updateCompetition = onCall<{ compId: string; patch: Partial<Pick<Competition, 'name' | 'organizer' | 'venue' | 'startDate' | 'endDate' | 'published' | 'archived' | 'registration' | 'imagePath'>> }>(
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
    const ref = db().doc(`competitions/${req.data.compId}`);
    const allowed = ['name', 'organizer', 'venue', 'startDate', 'endDate', 'published', 'archived', 'registration', 'imagePath'];
    const patch = Object.fromEntries(Object.entries(req.data.patch ?? {}).filter(([k]) => allowed.includes(k)));
    return db().runTransaction(async (tx) => {
      const s = await tx.get(ref);
      if (!s.exists) throw new HttpsError('not-found', 'Competition not found.');
      const comp = s.data() as Competition;
      if (!(req.auth!.token as Claims).admin && comp.ownerUid !== req.auth!.uid) throw new HttpsError('permission-denied', 'Only the organiser or an admin can edit this.');
      tx.update(ref, patch);
      tx.create(ref.collection('audit').doc(), { action: 'competition.update', at: Date.now(), byUid: req.auth!.uid, byName: req.auth!.token.email ?? '', target: ref.path, before: Object.fromEntries(Object.keys(patch).map((k) => [k, (comp as unknown as Record<string, unknown>)[k] ?? null])), after: patch });
      return { ok: true };
    });
  },
);

interface RegistrationRow {
  /** Present when editing an existing entry. */
  entryId?: string;
  athleteName: string;
  agegroup: string;
  gender: string;
  apparatus?: Apparatus;
  bestChampionship?: boolean;
  withdrawn?: boolean;
}

/**
 * Register or edit a team's athletes. Entries keep permanent ids; nothing is replaced.
 * Once any group has started scoring, only additions are allowed (unless an admin does it).
 */
export const registerTeam = onCall<{ compId: string; team: string; rows: RegistrationRow[] }>(async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const { compId, team, rows } = req.data ?? ({} as never);
  if (!compId || !team?.trim() || !Array.isArray(rows)) throw new HttpsError('invalid-argument', 'Competition, team and athletes are required.');
  const claims = req.auth.token as Claims;
  const compRef = db().doc(`competitions/${compId}`);

  return db().runTransaction(async (tx) => {
    const cs = await tx.get(compRef);
    if (!cs.exists) throw new HttpsError('not-found', 'Competition not found.');
    const comp = cs.data() as Competition;
    const privileged = claims.admin === true || comp.ownerUid === req.auth!.uid;
    if (!privileged && !comp.registration.open) throw new HttpsError('failed-precondition', 'Registration is closed.');
    const additionsOnly = comp.registration.additionsOnly && !privileged;

    const groupsSnap = await tx.get(compRef.collection('groups'));
    const groupByLabel = new Map(groupsSnap.docs.map((d) => [(d.data() as Group).label.toLowerCase(), d.id]));
    const existing = await tx.get(compRef.collection('entries').where('team', '==', team.trim()));
    const existingById = new Map(existing.docs.map((d) => [d.id, d.data() as Entry]));
    const activeCount = new Map<string, number>();
    existing.docs.forEach((d) => {
      const e = d.data() as Entry;
      if (!e.withdrawn) activeCount.set(e.groupId, (activeCount.get(e.groupId) ?? 0) + 1);
    });

    const results: { entryId: string; action: 'created' | 'updated' }[] = [];
    for (const r of rows) {
      const label = comp.type === 'invitational' ? `${r.agegroup} / ${r.gender} / ${APP_NAMES[r.apparatus ?? 'P']}` : `${r.agegroup} / ${r.gender}`;
      const groupId = groupByLabel.get(label.toLowerCase());
      if (!groupId) throw new HttpsError('invalid-argument', `There is no group "${label}" in this competition.`);
      if (r.entryId) {
        if (additionsOnly) throw new HttpsError('failed-precondition', 'Scoring has started, so existing athletes can no longer be changed. You can still add new ones.');
        const prev = existingById.get(r.entryId);
        if (!prev) throw new HttpsError('not-found', `Athlete ${r.athleteName} is not registered for ${team}.`);
        const ref = compRef.collection('entries').doc(r.entryId);
        const next = { athleteName: r.athleteName.trim(), agegroup: r.agegroup, gender: r.gender, groupId, withdrawn: !!r.withdrawn, ...(r.apparatus ? { apparatus: r.apparatus } : {}), ...(r.bestChampionship != null ? { bestChampionship: r.bestChampionship } : {}) };
        tx.update(ref, next);
        tx.create(compRef.collection('audit').doc(), { action: 'entry.update', at: Date.now(), byUid: req.auth!.uid, byName: req.auth!.token.email ?? '', target: ref.path, before: prev, after: next });
        results.push({ entryId: r.entryId, action: 'updated' });
      } else {
        const n = (activeCount.get(groupId) ?? 0) + 1;
        if (n > comp.settings.teamSize) throw new HttpsError('failed-precondition', `${team} already has ${comp.settings.teamSize} athletes in ${label}.`);
        activeCount.set(groupId, n);
        const ref = compRef.collection('entries').doc();
        const entry: Entry = { athleteName: r.athleteName.trim(), team: team.trim(), agegroup: r.agegroup, gender: r.gender, groupId, createdAt: Date.now(), ...(r.apparatus ? { apparatus: r.apparatus } : {}), ...(r.bestChampionship != null ? { bestChampionship: r.bestChampionship } : {}) };
        tx.create(ref, entry);
        tx.create(compRef.collection('audit').doc(), { action: 'entry.create', at: Date.now(), byUid: req.auth!.uid, byName: req.auth!.token.email ?? '', target: ref.path, after: entry });
        results.push({ entryId: ref.id, action: 'created' });
      }
    }
    return { results };
  });
});

const ROLES: Role[] = ['admin', 'state_admin', 'organizer', 'scorer'];

/** Admin only: give or remove a role. Replaces the hard-coded admin email. */
export const setRole = onCall<{ email: string; role: Role; enabled: boolean }>(async (req) => {
  if (!(req.auth?.token as Claims | undefined)?.admin) throw new HttpsError('permission-denied', 'Admins only.');
  const { email, role, enabled } = req.data ?? ({} as never);
  if (!ROLES.includes(role)) throw new HttpsError('invalid-argument', 'Unknown role.');
  const user = await getAuth().getUserByEmail(email.trim().toLowerCase()).catch(() => null);
  if (!user) throw new HttpsError('not-found', 'That person needs to sign in once first.');
  const claims = { ...(user.customClaims ?? {}), [role]: enabled };
  if (!enabled) delete claims[role];
  await getAuth().setCustomUserClaims(user.uid, claims);
  await db().collection('roleAudit').add({ at: Date.now(), byUid: req.auth!.uid, target: user.uid, email: user.email, role, enabled });
  return { ok: true };
});
