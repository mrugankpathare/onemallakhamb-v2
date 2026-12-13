/**
 * Copy competitions from the old site into the new layout.
 *
 *   SOURCE_CREDENTIALS=old-sa.json TARGET_CREDENTIALS=test-sa.json \
 *     npm run migrate --workspace @onemallakhamb/migrate -- [--write] [--only <legacyId>]
 *
 * Without --write it is a dry run: it reads the old data, converts it, and writes
 * migration-report.json with counts and warnings. The old data is never modified.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { randomBytes, scryptSync } from 'node:crypto';
import { cert, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { type LegacyCompetition, migrateCompetition } from './transform';

const LEGACY_PATH = 'artifacts/mallakkhamb/public/data/competitions';

const args = process.argv.slice(2);
const write = args.includes('--write');
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined;

function appFrom(envVar: string, name: string): App {
  const path = process.env[envVar];
  if (!path) throw new Error(`Set ${envVar} to a service-account JSON file.`);
  const sa = JSON.parse(readFileSync(path, 'utf8'));
  return initializeApp({ credential: cert(sa), storageBucket: `${sa.project_id}.appspot.com` }, name);
}

const hashPasscode = (p: string) => {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(p, salt, 32).toString('hex')}`;
};

async function main() {
  const source = getFirestore(appFrom('SOURCE_CREDENTIALS', 'source'));
  const targetApp = write ? appFrom('TARGET_CREDENTIALS', 'target') : undefined;

  const snap = only ? [await source.collection(LEGACY_PATH).doc(only).get()] : (await source.collection(LEGACY_PATH).get()).docs;
  const report: Record<string, unknown> = {};
  let dbConfigured = false;

  for (const d of snap) {
    if (!d.exists || d.id === 'global_settings') continue;
    const m = migrateCompetition(d.id, d.data() as LegacyCompetition);
    report[d.id] = {
      name: m.competition.name,
      groups: Object.keys(m.groups).length,
      entries: Object.keys(m.entries).length,
      scores: Object.keys(m.scores).length,
      warnings: m.warnings,
    };
    console.log(`${d.id}  ${m.competition.name}: ${Object.keys(m.entries).length} entries, ${Object.keys(m.scores).length} scores, ${m.warnings.length} warnings`);
    if (!targetApp) continue;

    const db = getFirestore(targetApp);
    if (!dbConfigured) {
      db.settings({ ignoreUndefinedProperties: true });
      dbConfigured = true;
    }
    const auth = getAuth(targetApp);
    const compRef = db.collection('competitions').doc(d.id);

    if (m.private.imageDataUrl?.startsWith('data:')) {
      const [meta, b64] = m.private.imageDataUrl.split(',');
      const contentType = meta?.match(/data:(.*?);/)?.[1] ?? 'image/jpeg';
      const path = `competitions/${d.id}/cover`;
      await getStorage(targetApp).bucket().file(path).save(Buffer.from(b64 ?? '', 'base64'), { contentType });
      m.competition.imagePath = path;
    }
    for (const [gid, emails] of Object.entries(m.private.scorerEmailsByGroup)) {
      for (const email of emails) {
        try {
          m.groups[gid]!.scorerUids.push((await auth.getUserByEmail(email)).uid);
        } catch {
          m.warnings.push(`Scorer ${email} has no account in the target project.`);
        }
      }
    }

    const writer = db.bulkWriter();
    writer.set(compRef, m.competition);
    for (const [id, g] of Object.entries(m.groups)) writer.set(compRef.collection('groups').doc(id), g);
    for (const [id, e] of Object.entries(m.entries)) writer.set(compRef.collection('entries').doc(id), e);
    for (const [id, s] of Object.entries(m.scores)) writer.set(compRef.collection('scores').doc(id), s);
    writer.set(compRef.collection('private').doc('config'), {
      ...(m.private.passcode ? { passcodeHash: hashPasscode(m.private.passcode) } : {}),
      scorerEmailsByGroup: m.private.scorerEmailsByGroup,
    });
    for (const [id, c] of Object.entries(m.private.contacts)) writer.set(compRef.collection('private').doc('contacts').collection('entries').doc(id), c);
    writer.create(compRef.collection('audit').doc(), {
      action: 'competition.update',
      at: Date.now(),
      byUid: 'migration',
      byName: 'Migration',
      target: compRef.path,
      after: { migratedFrom: `${LEGACY_PATH}/${d.id}` },
    });
    await writer.close();
  }

  writeFileSync('migration-report.json', JSON.stringify(report, null, 2));
  console.log(`\n${write ? 'Wrote' : 'Dry run.'} Report: migration-report.json`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
