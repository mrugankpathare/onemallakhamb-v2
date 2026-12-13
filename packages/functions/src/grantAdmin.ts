/**
 * One-off: make the first admin. Run locally with a service account for the project:
 *   GOOGLE_APPLICATION_CREDENTIALS=sa.json npx tsx src/grantAdmin.ts you@example.com
 */
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const email = process.argv[2];
if (!email) throw new Error('Usage: grantAdmin.ts <email>');
initializeApp();
const user = await getAuth().getUserByEmail(email);
await getAuth().setCustomUserClaims(user.uid, { ...(user.customClaims ?? {}), admin: true });
console.log(`${email} is now an admin. They need to sign out and in again.`);
