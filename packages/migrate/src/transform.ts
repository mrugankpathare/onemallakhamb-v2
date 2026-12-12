/**
 * Pure conversion from one legacy competition document
 * (/artifacts/mallakkhamb/public/data/competitions/{id}) to the new layout.
 * No Firestore access here, so it can be tested against real exported documents.
 */
import {
  type Apparatus,
  type Competition,
  type Entry,
  type Group,
  type GroupConfig,
  type JudgeFormat,
  type ScoreDoc,
  type ScoreInputs,
  type ScoreResult,
  type Stage,
  APPARATUS,
  APPARATUS_NAME,
  calculateScore,
  scoreId,
} from '@onemallakhamb/scoring';

/* ---------- legacy shapes (only the fields we read) ---------- */

type LegacyScore = number | (Partial<ScoreResult> & { jScores?: number[]; timestamp?: number });

export interface LegacyAthlete {
  id: number | string;
  name: string;
  team: string;
  agegroup: string;
  gender: string;
  apparatus?: string;
  email?: string;
  'best-championship'?: string;
  scores?: Partial<Record<Stage, Record<string, LegacyScore>>>;
}

export interface LegacyGroupState {
  phase?: string;
  judgeFormat?: string;
  formatSubmitted?: boolean;
  comp2_declared?: boolean;
  comp3_declared?: boolean;
  comp2_locked?: boolean;
  comp3_locked?: boolean;
  qualifiers?: Record<string, (number | string)[]>;
  manualRanks?: Record<string, number>;
}

export interface LegacyCompetition {
  name?: string;
  organizerName?: string;
  startDate?: string;
  endDate?: string;
  date?: string;
  ownerId?: string;
  ownerEmail?: string;
  createdAt?: { toMillis?: () => number; seconds?: number } | number;
  imageUrl?: string | null;
  published?: boolean;
  isArchived?: boolean;
  level?: string;
  allAthletes?: LegacyAthlete[];
  competitionSettings?: {
    type?: string;
    runComp2?: boolean;
    runComp3?: boolean;
    teamSize?: number;
    teamCount?: number;
    overallChampionship?: boolean;
    bestPlayerCount?: number;
    passcode?: string;
    scorers?: Record<string, string[]>;
    groups?: GroupConfig[];
  };
  competitionState?: Record<string, LegacyGroupState>;
}

/* ---------- output ---------- */

export interface Migrated {
  competition: Competition;
  groups: Record<string, Group>;
  entries: Record<string, Entry>;
  scores: Record<string, ScoreDoc>;
  /** Goes to competitions/{id}/private/... (admin-only). */
  private: {
    passcode?: string; // hashed by the CLI before writing
    contacts: Record<string, { email: string }>;
    /** Scorer emails per group id; the CLI resolves them to uids. */
    scorerEmailsByGroup: Record<string, string[]>;
    imageDataUrl?: string; // uploaded to Storage by the CLI
  };
  warnings: string[];
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export const groupIdFromKey = (key: string) => slug(key) || 'group';
export const entryIdFromLegacy = (id: number | string) => `legacy-${id}`;

const APP_FROM_NAME: Record<string, Apparatus> = { pole: 'P', rope: 'R', hanging: 'H', p: 'P', r: 'R', h: 'H' };
const toApparatus = (s?: string): Apparatus | undefined => (s ? APP_FROM_NAME[s.trim().toLowerCase()] : undefined);

function millis(v: LegacyCompetition['createdAt']): number {
  if (typeof v === 'number') return v;
  if (v?.toMillis) return v.toMillis();
  if (typeof v?.seconds === 'number') return v.seconds * 1000;
  return 0;
}

/** The legacy group key for an athlete, as the old site computed it. */
export function legacyGroupKey(a: LegacyAthlete, type: string | undefined): string {
  if (type === 'invitational') {
    const app = a.apparatus ? a.apparatus.charAt(0).toUpperCase() + a.apparatus.slice(1).toLowerCase() : 'Unknown';
    return `${a.agegroup} / ${a.gender} / ${app}`;
  }
  return `${a.agegroup} / ${a.gender}`;
}

/** Read a legacy score that may be keyed 'P' or 'Pole', and may be a bare number. */
function readLegacyScore(stageScores: Record<string, LegacyScore> | undefined, app: Apparatus): LegacyScore | undefined {
  if (!stageScores) return undefined;
  return stageScores[app] ?? stageScores[APPARATUS_NAME[app]];
}

export function migrateCompetition(legacyId: string, c: LegacyCompetition): Migrated {
  const warnings: string[] = [];
  const s = c.competitionSettings ?? {};
  const type = s.type === 'invitational' ? 'invitational' : 'federation';
  const state = c.competitionState ?? {};
  const groupConfigs = s.groups ?? [];

  const competition: Competition = {
    name: c.name ?? '(untitled)',
    organizer: c.organizerName ?? '',
    type,
    startDate: c.startDate ?? c.date ?? '',
    endDate: c.endDate ?? c.startDate ?? c.date ?? '',
    timeZone: 'Asia/Kolkata',
    published: !!c.published,
    archived: !!c.isArchived,
    level: (['district', 'state', 'national'] as const).find((l) => l === (c.level ?? '').toLowerCase()),
    settings: {
      runComp2: !!s.runComp2,
      runComp3: !!s.runComp3,
      teamCount: s.teamCount ?? 5,
      teamSize: s.teamSize ?? 6,
      overallChampionship: !!s.overallChampionship,
      ...(s.bestPlayerCount != null ? { bestPlayerCount: s.bestPlayerCount } : {}),
    },
    groupConfigs,
    registration: { open: false, additionsOnly: true },
    ownerUid: c.ownerId ?? '',
    createdAt: millis(c.createdAt),
  };
  if (!c.ownerId) warnings.push('No ownerId on competition.');

  // Groups
  const groups: Record<string, Group> = {};
  const keyToId = new Map<string, string>();
  Object.keys(state)
    .sort()
    .forEach((key, order) => {
      const st = state[key]!;
      const id = groupIdFromKey(key);
      keyToId.set(key, id);
      const parts = key.split(' / ');
      const isBest = key.startsWith('Best Player - ');
      const qualifiers: Group['qualifiers'] = {};
      for (const k of ['comp2_all_round', 'comp3_pole', 'comp3_rope', 'comp3_hanging'] as const) {
        if (st.qualifiers?.[k]) qualifiers[k] = st.qualifiers[k]!.map(entryIdFromLegacy);
      }
      const rankStage: Stage = st.comp2_declared && !isBest ? 'comp2' : 'comp1';
      const finals = st.phase === 'finals_scoring';
      groups[id] = {
        label: key,
        agegroup: isBest ? '' : parts[0] ?? '',
        gender: isBest ? key.slice('Best Player - '.length) : parts[1] ?? '',
        ...(parts[2] ? { apparatus: toApparatus(parts[2]) } : {}),
        order,
        phase: finals ? 'finals_scoring' : 'comp1_scoring',
        judgeFormat: (st.judgeFormat === '3_judge' ? '3_judge' : 'standard') as JudgeFormat,
        formatSubmitted: !!st.formatSubmitted,
        locked: { comp1: finals, comp2: !!st.comp2_locked, comp3: !!st.comp3_locked },
        declared: { comp2: !!st.comp2_declared, comp3: !!st.comp3_declared },
        qualifiers,
        ...(st.manualRanks && Object.keys(st.manualRanks).length
          ? {
              rankOverrides: {
                [rankStage]: Object.fromEntries(Object.entries(st.manualRanks).map(([aid, r]) => [entryIdFromLegacy(aid), r])),
              },
            }
          : {}),
        scorerUids: [],
      };
    });

  // Scorers
  const scorerEmailsByGroup: Record<string, string[]> = {};
  for (const [email, keys] of Object.entries(s.scorers ?? {})) {
    for (const key of keys) {
      const gid = keyToId.get(key);
      if (!gid) {
        warnings.push(`Scorer ${email} is assigned to unknown group "${key}".`);
        continue;
      }
      (scorerEmailsByGroup[gid] ??= []).push(email.toLowerCase());
    }
  }

  // Entries and scores
  const entries: Record<string, Entry> = {};
  const scores: Record<string, ScoreDoc> = {};
  const contacts: Record<string, { email: string }> = {};
  const createdAt = competition.createdAt;

  for (const a of c.allAthletes ?? []) {
    const entryId = entryIdFromLegacy(a.id);
    if (entries[entryId]) {
      warnings.push(`Duplicate athlete id ${a.id} (${a.name}); later one skipped.`);
      continue;
    }
    const key = legacyGroupKey(a, s.type);
    let groupId = keyToId.get(key);
    if (!groupId) {
      groupId = groupIdFromKey(key);
      warnings.push(`Athlete ${a.name} is in group "${key}", which has no group state. Created it.`);
      keyToId.set(key, groupId);
      groups[groupId] = {
        label: key,
        agegroup: a.agegroup,
        gender: a.gender,
        order: Object.keys(groups).length,
        phase: 'comp1_scoring',
        judgeFormat: 'standard',
        formatSubmitted: false,
        locked: {},
        declared: {},
        qualifiers: {},
        scorerUids: [],
      };
    }
    const app = toApparatus(a.apparatus);
    entries[entryId] = {
      athleteName: a.name,
      team: a.team,
      agegroup: a.agegroup,
      gender: a.gender,
      groupId,
      ...(app ? { apparatus: app } : {}),
      ...(a['best-championship'] != null ? { bestChampionship: a['best-championship'].toLowerCase() === 'yes' } : {}),
      createdAt,
    };
    if (a.email) contacts[entryId] = { email: a.email.toLowerCase() };

    for (const stage of ['comp1', 'comp2', 'comp3'] as Stage[]) {
      for (const ap of APPARATUS) {
        const raw = readLegacyScore(a.scores?.[stage], ap);
        if (raw == null) continue;
        // Invitational Best Player (comp2) scores belong to the Best Player group.
        const scoreGroupId =
          s.type === 'invitational' && stage === 'comp2' ? keyToId.get(`Best Player - ${a.gender}`) ?? groupId : groupId;
        const fmt = groups[scoreGroupId]?.judgeFormat ?? 'standard';
        const doc = toScoreDoc(entryId, scoreGroupId, stage, ap, raw, fmt, createdAt, warnings, a.name);
        if (doc) scores[scoreId(entryId, stage, ap)] = doc;
      }
    }
  }

  return {
    competition,
    groups,
    entries,
    scores,
    private: {
      ...(s.passcode ? { passcode: s.passcode } : {}),
      contacts,
      scorerEmailsByGroup,
      ...(c.imageUrl ? { imageDataUrl: c.imageUrl } : {}),
    },
    warnings,
  };
}

function toScoreDoc(
  entryId: string,
  groupId: string,
  stage: Stage,
  app: Apparatus,
  raw: LegacyScore,
  fmt: JudgeFormat,
  fallbackTime: number,
  warnings: string[],
  name: string,
): ScoreDoc | null {
  const base = { entryId, groupId, stage, apparatus: app, version: 1, updatedByUid: 'migration', updatedByName: 'Migration' };
  if (typeof raw === 'number') {
    // Very old data stored just the final number.
    return {
      ...base,
      inputs: {},
      result: { complete: true, jScores: [], superior: 0, time: 0, deductions: 0, timeDeduction: 0, averageScore: raw, tieBreakerScore: 0 },
      updatedAt: fallbackTime,
    };
  }
  const js = raw.jScores ?? [];
  if (!js.length && !raw.averageScore) return null; // empty placeholder object
  const inputs: ScoreInputs = {
    j1: js[0],
    j2: js[1],
    j3: js[2],
    j4: js[3],
    superior: fmt === '3_judge' ? undefined : raw.superior,
    time: raw.time,
    deductions: raw.deductions ?? 0,
  };
  // Keep the stored result exactly as it was (it is what was published), but check it.
  const stored: ScoreResult = {
    complete: js.length > 0,
    jScores: js,
    superior: raw.superior ?? 0,
    time: raw.time ?? 0,
    deductions: raw.deductions ?? 0,
    timeDeduction: raw.timeDeduction ?? 0,
    averageScore: raw.averageScore ?? 0,
    ...(raw.baseScore != null ? { baseScore: raw.baseScore } : {}),
    tieBreakerScore: Number.isFinite(raw.tieBreakerScore) ? raw.tieBreakerScore! : 0,
  };
  if (js.length) {
    const recomputed = calculateScore(inputs, fmt);
    if (Math.abs(recomputed.averageScore - stored.averageScore) > 0.0005) {
      warnings.push(
        `${name} ${stage} ${APPARATUS_NAME[app]}: stored ${stored.averageScore.toFixed(3)} but rules give ${recomputed.averageScore.toFixed(3)} (kept stored).`,
      );
    }
  }
  return { ...base, inputs, result: stored, updatedAt: raw.timestamp ?? fallbackTime };
}
