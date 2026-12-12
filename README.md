# OneMallakhamb v2

Rebuild of OneMallakhamb on TypeScript, React, Vite and Firebase. Browsers only read data; every
write goes through a Cloud Function that checks permissions, calculates the score with the shared
rules module, and writes an audit entry in the same transaction.

## Layout

| Path | What |
|---|---|
| `packages/scoring` | Competition rules as one tested module, plus the Firestore data model. Shared by web and functions. See `NOTES.md` for differences from the old site. |
| `packages/functions` | Cloud Functions (region `asia-south1`). `submitScore` is the only way a score is written. |
| `packages/web` | React app. Routes: `/`, `/c/:compId`, `/c/:compId/:groupId`, `/profile`, `/admin`. |
| `packages/migrate` | Converts old competitions into the new layout. Dry run by default; checks every stored score against the new rules and reports differences. |
| `firestore.rules` | Public read of published competitions; no client writes at all. |

## Running locally

```sh
npm install
npm test
npm run typecheck
cp packages/web/.env.example packages/web/.env.local   # fill in the TEST project's web config
npx firebase-tools emulators:start                     # in one terminal
npm run dev --workspace @onemallakhamb/web             # in another
```

Never point a dev build at the live `mallakkhamb` project.
