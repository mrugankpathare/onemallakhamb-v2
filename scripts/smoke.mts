/**
 * End-to-end check of the real app code (packages/web/src/lib/actions.ts) against the local
 * emulators, with firestore.rules enforced. Start the emulators first: npm run emulators
 * then: npm run smoke
 */
(globalThis as { __OM_ENV__?: Record<string, string> }).__OM_ENV__ = { VITE_USE_EMULATORS: 'true' };
const P = 'demo-onemallakhamb';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';

const { initializeApp: adminInit } = await import('firebase-admin/app');
const { getFirestore: adminDb } = await import('firebase-admin/firestore');
const { createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } = await import('firebase/auth');
const { doc, getDoc, setDoc, collection, getDocs, updateDoc, deleteDoc } = await import('firebase/firestore');
const A = await import('../packages/web/src/lib/actions');
const { auth, db } = await import('../packages/web/src/lib/firebase');
const { scoreResult } = await import('@onemallakhamb/scoring');

adminInit({ projectId: P });
const adb = adminDb();
let failures = 0;
const ok = (c: unknown, m: string) => {
  if (!c) {
    failures++;
    console.error('FAIL -', m);
  } else console.log('ok   -', m);
};
const err = async (p: Promise<unknown>) => {
  try {
    await p;
    return '';
  } catch (e) {
    return (e as Error).message || String((e as { code?: string }).code);
  }
};

await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${P}/accounts`, { method: 'DELETE' });
await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${P}/databases/(default)/documents`, { method: 'DELETE' });

const uids: Record<string, string> = {};
for (const who of ['admin', 'scorer', 'rando']) {
  const c = await createUserWithEmailAndPassword(auth, `${who}@test.in`, 'secret123');
  uids[who] = c.user.uid;
  await A.registerUserLookup();
  await signOut(auth);
}
await adb.doc(`roles/${uids.admin}`).set({ admin: true }); // first admin is set up in the console
const as = async (who: string) => {
  await signOut(auth);
  await signInWithEmailAndPassword(auth, `${who}@test.in`, 'secret123');
  return A.loadRoles(auth.currentUser!.uid);
};

let roles = await as('rando');
ok(/organiser access/.test(await err(A.createCompetition({ name: 'x', organizer: '', type: 'federation', startDate: '2026-12-20', endDate: '', timeZone: '', settings: { runComp2: false, runComp3: false, teamCount: 5, teamSize: 6, overallChampionship: false }, groupConfigs: [{ prefix: 'U', limit: 14, gender: 'Boys' }] }))), 'non-organiser cannot create a competition');
ok(/Only admins/.test(await err(A.setRole('rando@test.in', 'admin', true))), 'non-admin cannot give themselves admin');

roles = await as('admin');
ok(roles.admin === true, 'admin role loaded from roles doc');
await A.setRole('scorer@test.in', 'organizer', true);
ok((await adb.doc(`roles/${uids.scorer}`).get()).data()?.organizer === true, 'admin gives a role by email');
await A.setRole('scorer@test.in', 'organizer', false);

const compId = await A.createCompetition({
  name: 'Smoke Test Cup', organizer: 'Test', type: 'federation', startDate: '2026-12-20', endDate: '', timeZone: 'Asia/Kolkata',
  settings: { runComp2: true, runComp3: true, teamCount: 2, teamSize: 3, overallChampionship: true },
  groupConfigs: [{ prefix: 'U', limit: 14, gender: 'Boys', p: true, r: true, h: false, comp2_qualifiers: 3, comp3_qualifiers: 2 }],
});
ok(!!compId, 'admin creates a competition (with its audit entry)');
const G = 'u-14-boys';

roles = await as('rando');
ok((await err(getDoc(doc(db, 'competitions', compId)))) !== '', 'unpublished competition hidden from others');
ok(/Registration is closed|not open for registration/.test(await err(A.registerTeam(compId, 'Pune A', [{ athleteName: 'X', agegroup: 'U-14', gender: 'Boys' }]))), 'registration closed until the organiser opens it');

roles = await as('admin');
await A.updateCompetition(compId, { registration: { open: true, additionsOnly: false }, published: true });

roles = await as('rando');
const ids = async (team: string, names: string[]) => (await A.registerTeam(compId, team, names.map((n) => ({ athleteName: n, agegroup: 'U-14', gender: 'Boys' })))).map((r) => r.entryId);
const pune = await ids('Pune A', ['P1', 'P2', 'P3']);
const thane = await ids('Thane', ['T1', 'T2']);
ok(pune.length === 3 && thane.length === 2, 'two teams registered by a regular user');
ok(/already has 3/.test(await err(A.registerTeam(compId, 'Pune A', [{ athleteName: 'P4', agegroup: 'U-14', gender: 'Boys' }]))), 'team size limit');
const upd = await A.registerTeam(compId, 'Pune A', [{ entryId: pune[0], athleteName: 'P1 Corrected', agegroup: 'U-14', gender: 'Boys' }]);
ok(upd[0]!.action === 'updated' && upd[0]!.entryId === pune[0], 'registration edits keep the same entry id');
ok((await err(updateDoc(doc(db, 'competitions', compId, 'entries', pune[0]!), { athleteName: 'sneaky' }))) !== '', 'editing an entry without an audit entry is refused');
ok((await err(deleteDoc(doc(db, 'competitions', compId, 'entries', pune[0]!)))) !== '', 'entries cannot be deleted');

const save = (id: string, app: 'P' | 'R' | 'H', j: number, base = 0, force = false, stage: 'comp1' | 'comp2' = 'comp1') =>
  A.saveScore({ compId, entryId: id, stage, apparatus: app, inputs: { j1: j, j2: j, j3: j, j4: j, superior: j, time: 80 }, baseVersion: base, force }, roles);

roles = await as('admin');
ok(/judge format/.test(await err(save(pune[0]!, 'P', 9))), 'scoring refused before judge format is submitted');
await A.submitJudgeFormat(compId, G, 'standard');
ok((await getDoc(doc(db, 'competitions', compId))).data()?.registration.additionsOnly === true, 'submitting the format switches registration to additions-only');

roles = await as('scorer');
ok(/not assigned/.test(await err(save(pune[0]!, 'P', 9))), 'unassigned scorer refused');
roles = await as('admin');
await A.setScorers(compId, G, ['scorer@test.in']);
roles = await as('scorer');

// Bypassing the app: writing a score straight to Firestore must still obey the rules.
const sid = `${pune[0]}_comp1_P`;
ok((await err(setDoc(doc(db, 'competitions', compId, 'scores', sid), { entryId: pune[0], groupId: G, stage: 'comp1', apparatus: 'P', format: 'standard', inputs: { j1: 10, j2: 10, j3: 10, j4: 10, superior: 10 }, version: 1, updatedAt: new Date(), updatedByUid: uids.scorer, updatedByName: 'x', auditId: 'fake' }))) !== '', 'direct score write without an audit entry is refused');

const marks: Record<string, number> = { [pune[0]!]: 9.0, [pune[1]!]: 8.8, [pune[2]!]: 8.6, [thane[0]!]: 8.7, [thane[1]!]: 7.0 };
for (const [id, j] of Object.entries(marks)) for (const app of ['P', 'R'] as const) await save(id, app, j);
ok(true, 'assigned scorer saves 10 scores');
ok(/can no longer be changed|only change/.test(await err(A.registerTeam(compId, 'Pune A', [{ entryId: pune[0], athleteName: 'Changed', agegroup: 'U-14', gender: 'Boys' }]))), 'registered athletes locked once scoring starts');

roles = await as('admin');
const conflict = await err(save(thane[1]!, 'P', 7.5, 0));
ok(/changed this score/.test(conflict), `conflict detected on a stale edit ("${conflict}")`);
ok((await save(thane[1]!, 'P', 7.5, 0, true)).version === 2, 'overwrite after conflict');

const s = (await getDoc(doc(db, 'competitions', compId, 'scores', sid))).data();
ok(Math.abs(scoreResult(s as never).averageScore - 9) < 1e-9 && !('result' in s!), 'only marks are stored; the score is recalculated (9.000)');
const audits = (await getDocs(collection(db, 'competitions', compId, 'audit'))).docs.filter((d) => d.data().kind === 'scores');
ok(audits.length === 11, `audit entry for every score save (${audits.length})`);
ok((await err(updateDoc(audits[0]!.ref, { after: null }))) !== '', 'audit entries cannot be edited');

roles = await as('scorer');
ok(/organiser or an admin/.test(await err(A.lockStage(compId, G, 'comp1'))), 'scorer cannot lock');
roles = await as('admin');
await A.lockStage(compId, G, 'comp1');
const g = (await getDoc(doc(db, 'competitions', compId, 'groups', G))).data()!;
ok(JSON.stringify(g.qualifiers.comp2_all_round) === JSON.stringify([pune[0], pune[1], thane[0]]), 'all-round final: top 3, max 2 per team (P3 skipped)');
ok(JSON.stringify(g.qualifiers.comp3_pole) === JSON.stringify([pune[0], pune[1]]), 'pole final: top 2');

roles = await as('scorer');
ok(/closed|locked/.test(await err(save(pune[0]!, 'P', 1, 1))), 'qualification scores refused after lock');
ok(/did not qualify/.test(await err(save(pune[2]!, 'P', 9, 0, false, 'comp2'))), 'non-qualifier refused in final');
ok((await save(pune[0]!, 'P', 9, 0, false, 'comp2')).version === 1, 'qualifier scored in final');

// Owner (not admin) cannot unlock.
roles = await as('admin');
await A.setRole('rando@test.in', 'organizer', true);
roles = await as('rando');
const c2 = await A.createCompetition({ name: 'Three Judge Cup', organizer: '', type: 'federation', startDate: '2026-12-21', endDate: '', timeZone: '', settings: { runComp2: false, runComp3: false, teamCount: 5, teamSize: 6, overallChampionship: false }, groupConfigs: [{ prefix: 'U', limit: 12, gender: 'Girls', p: true, r: true, h: false }] });
await A.updateCompetition(c2, { registration: { open: true, additionsOnly: false } });
const [isha] = (await A.registerTeam(c2, 'Nashik', [{ athleteName: 'Isha', agegroup: 'U-12', gender: 'Girls' }])).map((r) => r.entryId);
await A.submitJudgeFormat(c2, 'u-12-girls', '3_judge');
const r3 = await A.saveScore({ compId: c2, entryId: isha!, stage: 'comp1', apparatus: 'P', inputs: { j1: 8.4, j2: 8.1, j3: 8.7 }, baseVersion: 0 }, roles);
const s3 = (await getDoc(doc(db, 'competitions', c2, 'scores', `${isha}_comp1_P`))).data();
ok(r3.version === 1 && Math.abs(scoreResult(s3 as never).averageScore - 8.4) < 1e-9, 'organiser: 3-judge score with blank time saves (8.400)');
ok(/out of range|could not be saved/.test(await err(A.saveScore({ compId: c2, entryId: isha!, stage: 'comp1', apparatus: 'R', inputs: { j1: 12, j2: 8, j3: 8 }, baseVersion: 0 }, roles))), 'marks above 10 refused');
await A.lockStage(c2, 'u-12-girls', 'comp1');
ok((await getDoc(doc(db, 'competitions', c2, 'groups', 'u-12-girls'))).data()!.phase === 'complete', 'no finals: group completes on lock');
ok(/Only an admin can unlock/.test(await err(A.unlockStage(c2, 'u-12-girls', 'comp1'))), 'organiser cannot unlock');
roles = await as('admin');
await A.unlockStage(c2, 'u-12-girls', 'comp1');
ok((await getDoc(doc(db, 'competitions', c2, 'groups', 'u-12-girls'))).data()!.phase === 'comp1_scoring', 'admin can unlock');

await signOut(auth);
ok((await getDoc(doc(db, 'competitions', compId, 'scores', sid))).exists(), 'signed-out visitors can read a published competition');
ok((await err(getDocs(collection(db, 'competitions', compId, 'audit')))) !== '', 'audit log hidden from the public');

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
