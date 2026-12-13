// End-to-end check against the local emulators. Start them first: npm run emulators
// then: npm run smoke
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
const { initializeApp } = await import('firebase-admin/app');
const { getAuth } = await import('firebase-admin/auth');
const { getFirestore } = await import('firebase-admin/firestore');
const P = 'demo-onemallakhamb';
initializeApp({ projectId: P });
const AUTH = `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts`;
const ok = (c, m) => { if (!c) { console.error('FAIL:', m); process.exitCode = 1; } else console.log('ok  -', m); };

async function user(email) {
  let r = await fetch(`${AUTH}:signUp?key=x`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'secret123', returnSecureToken: true }) }).then((r) => r.json());
  return { uid: r.localId, email };
}
async function token(email) {
  const r = await fetch(`${AUTH}:signInWithPassword?key=x`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'secret123', returnSecureToken: true }) }).then((r) => r.json());
  return r.idToken;
}
async function call(name, data, tok) {
  const r = await fetch(`http://127.0.0.1:5001/${P}/asia-south1/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify({ data }) });
  return r.json();
}

await fetch('http://127.0.0.1:9099/emulator/v1/projects/' + P + '/accounts', { method: 'DELETE' });
await fetch('http://127.0.0.1:8080/emulator/v1/projects/' + P + '/databases/(default)/documents', { method: 'DELETE' });
const admin = await user('admin@test.in');
const scorer = await user('scorer@test.in');
const rando = await user('rando@test.in');
await getAuth().setCustomUserClaims(admin.uid, { admin: true });
const A = await token('admin@test.in'), S = await token('scorer@test.in'), R = await token('rando@test.in');

let r = await call('createCompetition', { name: 'x', startDate: '2026-12-20', groupConfigs: [] }, R);
ok(r.error?.status === 'PERMISSION_DENIED', 'non-organiser cannot create a competition');

r = await call('createCompetition', {
  name: 'Smoke Test Cup', organizer: 'Test', startDate: '2026-12-20', type: 'federation',
  settings: { runComp2: true, runComp3: true, teamCount: 2, teamSize: 3, overallChampionship: true },
  groupConfigs: [{ prefix: 'U', limit: 14, gender: 'Boys', p: true, r: true, h: false, comp2_qualifiers: 3, comp3_qualifiers: 2 }],
}, A);
const compId = r.result?.compId; ok(!!compId, 'admin creates a competition');
const db = getFirestore();
const groups = await db.collection(`competitions/${compId}/groups`).get();
ok(groups.docs.map((d) => d.id).join() === 'u-14-boys', 'group u-14-boys created');
const G = 'u-14-boys';

r = await call('registerTeam', { compId, team: 'Pune A', rows: [{ athleteName: 'A1', agegroup: 'U-14', gender: 'Boys' }] }, R);
ok(r.error?.message === 'Registration is closed.', 'registration closed by default');
await call('updateCompetition', { compId, patch: { registration: { open: true, additionsOnly: false }, published: true } }, A);

const reg = async (team, names) => (await call('registerTeam', { compId, team, rows: names.map((n) => ({ athleteName: n, agegroup: 'U-14', gender: 'Boys' })) }, R)).result.results.map((x) => x.entryId);
const pune = await reg('Pune A', ['P1', 'P2', 'P3']);
const thane = await reg('Thane', ['T1', 'T2']);
ok(pune.length === 3 && thane.length === 2, 'two teams registered');
r = await call('registerTeam', { compId, team: 'Pune A', rows: [{ athleteName: 'P4', agegroup: 'U-14', gender: 'Boys' }] }, R);
ok(/already has 3/.test(r.error?.message ?? ''), 'team size limit enforced');
r = await call('registerTeam', { compId, team: 'Pune A', rows: [{ entryId: pune[0], athleteName: 'P1 Corrected', agegroup: 'U-14', gender: 'Boys' }] }, R);
ok(r.result?.results[0].action === 'updated', 'registration edits keep the same entry id');

const score = (entryId, app, j, tok, baseVersion = 0, force) => call('submitScore', { compId, entryId, stage: 'comp1', apparatus: app, inputs: { j1: j, j2: j, j3: j, j4: j, superior: j, time: 80 }, baseVersion, force }, tok);
r = await score(pune[0], 'P', 9, A);
ok(/judge format/.test(r.error?.message ?? ''), 'scoring refused before judge format is submitted');
await call('submitJudgeFormat', { compId, groupId: G, format: 'standard' }, A);
r = await score(pune[0], 'P', 9, S);
ok(/not assigned/.test(r.error?.message ?? ''), 'unassigned scorer refused');
r = await call('setScorers', { compId, groupId: G, emails: ['scorer@test.in'] }, A);
ok(r.result?.ok, 'scorer assigned');
r = await score(pune[0], 'H', 9, S);
ok(/Hanging is not part/.test(r.error?.message ?? ''), 'Hanging refused for a group without it');

const marks = { [pune[0]]: 9.0, [pune[1]]: 8.8, [pune[2]]: 8.6, [thane[0]]: 8.7, [thane[1]]: 7.0 };
for (const [id, j] of Object.entries(marks)) {
  for (const app of ['P', 'R']) { r = await score(id, app, j, S); if (r.error) console.error(r.error); }
}
ok(r.result?.version === 1, 'scorer saves scores');
const c1 = (await db.doc(`competitions/${compId}`).get()).data();
ok(c1.registration.additionsOnly === true, 'registration switches to additions-only after first score');
r = await call('registerTeam', { compId, team: 'Pune A', rows: [{ entryId: pune[0], athleteName: 'Changed', agegroup: 'U-14', gender: 'Boys' }] }, R);
ok(/can no longer be changed/.test(r.error?.message ?? ''), 'registered athletes locked once scoring starts');

r = await score(thane[1], 'P', 7.5, A, 0);
ok(r.error?.message === 'conflict' && /changed this score/.test(r.error?.details?.message ?? ''), 'conflict detected when editing a stale score');
r = await score(thane[1], 'P', 7.5, A, 0, true);
ok(r.result?.version === 2, 'overwrite after conflict');

const s = (await db.doc(`competitions/${compId}/scores/${pune[0]}_comp1_P`).get()).data();
ok(Math.abs(s.result.averageScore - 9) < 1e-9, 'score calculated on the server');
const audits = await db.collection(`competitions/${compId}/audit`).where('action', 'in', ['score.create', 'score.update']).get();
ok(audits.size === 11, `audit entry for every score save (${audits.size})`);

r = await call('lockStage', { compId, groupId: G, stage: 'comp1' }, S);
ok(r.error?.status === 'PERMISSION_DENIED', 'scorer cannot lock');
r = await call('lockStage', { compId, groupId: G, stage: 'comp1' }, A);
ok(r.result?.ok, 'admin locks qualification');
const g = (await db.doc(`competitions/${compId}/groups/${G}`).get()).data();
console.log('    qualifiers', JSON.stringify(g.qualifiers));
ok(JSON.stringify(g.qualifiers.comp2_all_round) === JSON.stringify([pune[0], pune[1], thane[0]]), 'all-round final: top 3 with max 2 per team (P3 skipped)');
ok(JSON.stringify(g.qualifiers.comp3_pole) === JSON.stringify([pune[0], pune[1]]), 'pole final: top 2');
r = await score(pune[0], 'P', 1, S);
ok(/locked|closed/.test(r.error?.message ?? ''), 'qualification scores refused after lock');
r = await call('submitScore', { compId, entryId: pune[2], stage: 'comp2', apparatus: 'P', inputs: { j1: 9, j2: 9, j3: 9, j4: 9, superior: 9 }, baseVersion: 0 }, S);
ok(/did not qualify/.test(r.error?.message ?? ''), 'non-qualifier refused in final');
r = await call('submitScore', { compId, entryId: pune[0], stage: 'comp2', apparatus: 'P', inputs: { j1: 9, j2: 9, j3: 9, j4: 9, superior: 9 }, baseVersion: 0 }, S);
ok(r.result?.version === 1, 'qualifier scored in final');
r = await call('unlockStage', { compId, groupId: G, stage: 'comp1' }, R);
ok(r.error?.status === 'PERMISSION_DENIED', 'only admin can unlock');

// 3-judge format with blank time on a fresh group
r = await call('createCompetition', { name: 'Three Judge Cup', startDate: '2026-12-21', type: 'federation', settings: { runComp2: false, runComp3: false, teamCount: 5, teamSize: 6 }, groupConfigs: [{ prefix: 'U', limit: 12, gender: 'Girls', p: true, r: true, h: false }] }, A);
const c2 = r.result.compId;
await call('updateCompetition', { compId: c2, patch: { registration: { open: true, additionsOnly: false } } }, A);
const [isha] = (await call('registerTeam', { compId: c2, team: 'Nashik', rows: [{ athleteName: 'Isha', agegroup: 'U-12', gender: 'Girls' }] }, A)).result.results.map((x) => x.entryId);
await call('submitJudgeFormat', { compId: c2, groupId: 'u-12-girls', format: '3_judge' }, A);
r = await call('submitScore', { compId: c2, entryId: isha, stage: 'comp1', apparatus: 'P', inputs: { j1: 8.4, j2: 8.1, j3: 8.7 }, baseVersion: 0 }, A);
ok(r.result?.version === 1 && Math.abs(r.result.result.averageScore - 8.4) < 1e-9, '3-judge score with blank time saves (8.400)');
r = await call('lockStage', { compId: c2, groupId: 'u-12-girls', stage: 'comp1' }, A);
const g2 = (await db.doc(`competitions/${c2}/groups/u-12-girls`).get()).data();
ok(g2.phase === 'complete', 'competition with no finals completes on lock');

// Security rules: browsers can read published data but cannot write anything.
const FS = `http://127.0.0.1:8080/v1/projects/${P}/databases/(default)/documents`;
let res = await fetch(`${FS}/competitions/${compId}`);
ok(res.status === 200, 'anyone can read a published competition');
res = await fetch(`${FS}/competitions/${compId}/scores/${pune[0]}_comp1_P`);
ok(res.status === 200, 'anyone can read its scores');
res = await fetch(`${FS}/competitions/${compId}/scores/${pune[0]}_comp1_P?updateMask.fieldPaths=result`, { method: 'PATCH', headers: { authorization: `Bearer ${A}`, 'content-type': 'application/json' }, body: JSON.stringify({ fields: { result: { nullValue: null } } }) });
ok(res.status === 403, 'even an admin cannot write a score directly from the browser');
res = await fetch(`${FS}/competitions/${compId}/audit`, { headers: { authorization: `Bearer ${R}` } });
ok(res.status === 403, 'audit log hidden from the public');
res = await fetch(`${FS}/competitions/${c2}`);
ok(res.status === 403, 'unpublished competition hidden');
