import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, initializeFirestore, memoryLocalCache, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';

// import.meta.env in the browser build; scripts/smoke.mts sets globalThis.__OM_ENV__ under Node.
const env: Record<string, string | undefined> = import.meta.env ?? (globalThis as { __OM_ENV__?: Record<string, string> }).__OM_ENV__ ?? {};

export const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY || 'demo-key',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID || 'demo-onemallakhamb',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  appId: env.VITE_FIREBASE_APP_ID,
});

export const auth = getAuth(app);
/** Cached on the device so leaderboards and the scoring console keep working offline. */
export const db = initializeFirestore(app, {
  localCache: typeof indexedDB === 'undefined' ? memoryLocalCache() : persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});

if (env.VITE_USE_EMULATORS === 'true') {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

// Dev-only hook so screenshot scripts can sign in against the auth emulator.
if (import.meta.env?.DEV && env.VITE_USE_EMULATORS === 'true') {
  (window as unknown as { __omAuth?: unknown }).__omAuth = auth;
}
