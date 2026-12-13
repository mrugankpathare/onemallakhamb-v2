// Imported first by index.ts: ES module imports run before the importing module's body,
// so global options must be set in their own module to apply to every function.
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { setGlobalOptions } from 'firebase-functions/v2';

initializeApp();
setGlobalOptions({ region: 'asia-south1', enforceAppCheck: process.env.FUNCTIONS_EMULATOR !== 'true' && process.env.ENFORCE_APP_CHECK === 'true' });

// Blank judge marks or time (e.g. no J4 in 3-judge format) arrive as undefined; skip them.
getFirestore().settings({ ignoreUndefinedProperties: true });
