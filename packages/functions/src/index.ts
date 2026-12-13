import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { setGlobalOptions } from 'firebase-functions/v2';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  type Apparatus,
  type AuditEntry,
  type Competition,
  type Entry,
  type Group,
  type ScoreDoc,
  type ScoreInputs,
  type Stage,
  APPARATUS,
  calculateScore,
  isHangingEligible,
  scoreId,
} from '@onemallakhamb/scoring';
import { type Claims, scoreSaveRefusal } from './guards';

initializeApp();
setGlobalOptions({ region: 'asia-south1', enforceAppCheck: process.env.FUNCTIONS_EMULATOR !== 'true' });
const db = getFirestore();

const STAGES: Stage[] = ['comp1', 'comp2', 'comp3'];
const FINAL_LIST: Record<Apparatus, keyof Group['qualifiers']> = { P: 'comp3_pole', R: 'comp3_rope', H: 'comp3_hanging' };

interface SubmitScoreRequest {
  compId: string;
  entryId: string;
  stage: Stage;
  apparatus: Apparatus;
  inputs: ScoreInputs;
  /** Version of the score the scorer was looking at (0 = new). Mismatch → conflict. */
  baseVersion: number;
  /** Set after the scorer has seen the conflict warning and chosen to overwrite. */
  force?: boolean;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 ? v : undefined);

/**
 * The only way a score is written. Checks permission, locks and format, calculates the score
 * with the shared module, and writes the score and its audit entry in one transaction.
 */
export const submitScore = onCall<SubmitScoreRequest>(async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in to score.');
  const { compId, entryId, stage, apparatus, baseVersion, force } = req.data ?? ({} as SubmitScoreRequest);
  if (!compId || !entryId || !STAGES.includes(stage) || !APPARATUS.includes(apparatus)) {
    throw new HttpsError('invalid-argument', 'Missing or invalid score details.');
  }
  const inputs: ScoreInputs = {
    j1: num(req.data.inputs?.j1),
    j2: num(req.data.inputs?.j2),
    j3: num(req.data.inputs?.j3),
    j4: num(req.data.inputs?.j4),
    superior: num(req.data.inputs?.superior),
    time: num(req.data.inputs?.time),
    deductions: num(req.data.inputs?.deductions) ?? 0,
  };

  const uid = req.auth.uid;
  const claims = req.auth.token as Claims;
  const byName = (req.auth.token.name as string | undefined) ?? req.auth.token.email ?? uid;
  const compRef = db.doc(`competitions/${compId}`);
  const entryRef = compRef.collection('entries').doc(entryId);
  const scoreRef = compRef.collection('scores').doc(scoreId(entryId, stage, apparatus));

  return db.runTransaction(async (tx) => {
    const [compSnap, entrySnap, scoreSnap] = await Promise.all([tx.get(compRef), tx.get(entryRef), tx.get(scoreRef)]);
    if (!compSnap.exists || !entrySnap.exists) throw new HttpsError('not-found', 'Competition or athlete not found.');
    const comp = compSnap.data() as Competition;
    const entry = entrySnap.data() as Entry;

    const groupRef = compRef.collection('groups').doc(entry.groupId);
    const groupSnap = await tx.get(groupRef);
    if (!groupSnap.exists) throw new HttpsError('not-found', 'Group not found.');
    const group = groupSnap.data() as Group;

    if (apparatus === 'H' && !isHangingEligible(entry, comp.groupConfigs)) {
      throw new HttpsError('failed-precondition', 'Hanging is not part of this group.');
    }
    const qualList = stage === 'comp2' ? group.qualifiers.comp2_all_round : stage === 'comp3' ? group.qualifiers[FINAL_LIST[apparatus]] : undefined;
    const refusal = scoreSaveRefusal({
      uid,
      claims,
      ownerUid: comp.ownerUid,
      group,
      stage,
      isQualified: stage === 'comp1' || (qualList ?? []).includes(entryId),
    });
    if (refusal) throw new HttpsError('permission-denied', refusal);

    const existing = scoreSnap.exists ? (scoreSnap.data() as ScoreDoc) : undefined;
    const currentVersion = existing?.version ?? 0;
    if (currentVersion !== baseVersion && !force) {
      throw new HttpsError('aborted', 'conflict', {
        conflict: true,
        current: existing,
        message: `${existing?.updatedByName ?? 'Someone'} changed this score ${Math.round((Date.now() - (existing?.updatedAt ?? 0)) / 1000)} s ago.`,
      });
    }

    const result = calculateScore(inputs, group.judgeFormat);
    const now = Date.now();
    const next: ScoreDoc = {
      entryId,
      groupId: entry.groupId,
      stage,
      apparatus,
      inputs,
      result,
      version: currentVersion + 1,
      updatedAt: now,
      updatedByUid: uid,
      updatedByName: byName,
    };
    const audit: AuditEntry = {
      action: existing ? 'score.update' : 'score.create',
      at: now,
      byUid: uid,
      byName,
      target: scoreRef.path,
      before: existing ? { inputs: existing.inputs, result: existing.result } : null,
      after: { inputs, result },
    };
    tx.set(scoreRef, next);
    // Once scoring starts, registration can only add athletes, never change or remove them.
    if (!comp.registration?.additionsOnly) tx.update(compRef, { 'registration.additionsOnly': true });
    tx.create(compRef.collection('audit').doc(), { ...audit, serverTime: FieldValue.serverTimestamp() });
    return { version: next.version, result };
  });
});

export { declareStage, lockStage, setRankOverrides, setScorers, submitJudgeFormat, unlockStage } from './groupAdmin';
export { createCompetition, registerTeam, setRole, updateCompetition } from './competitionAdmin';
