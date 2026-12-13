# OneMallakhamb v2

Rebuild of OneMallakhamb on TypeScript, React, Vite and Firebase, on the **free Spark plan**.

There are no server functions. Instead, `firestore.rules` is the server: it checks every write
(who may score which group, locks, judge format, qualifiers, registration windows), requires
every change to carry a new audit entry written in the same batch, and makes audit entries
impossible to edit or delete. Scores store only the judges' marks; every screen recalculates
results with the shared rules module, so a stored total can never be faked.

## Layout

| Path | What |
|---|---|
| `packages/scoring` | Competition rules as one tested module, the Firestore data model, and the score-permission check. See `NOTES.md` for differences from the old site. |
| `packages/web` | React app. `src/lib/actions.ts` holds every write. Routes: `/`, `/new`, `/c/:id`, `/c/:id/register`, `/c/:id/:group`, `/c/:id/:group/score`, `/admin`. |
| `packages/migrate` | Converts old competitions into the new layout. Dry run by default; reports any old total that differs from what the rules give. |
| `firestore.rules` | All access control. |
| `scripts/smoke.mts` | 36 end-to-end checks of the real app code against the emulators with the rules enforced. |

## Roles

Roles live in `roles/{uid}` (`admin`, `state_admin`, `organizer`). Admins manage them on `/admin`.
The very first admin is added by hand in the Firebase console: Firestore → collection `roles` →
document id = your user UID (Authentication tab, after signing in once) → field `admin` (boolean) = true.

## Commands

```sh
npm install
npm test && npm run typecheck
npm run emulators          # terminal 1
npm run smoke              # terminal 2: end-to-end checks
npm run deploy:test        # rules + website to the onemallakhambv2 test project
```

Never point a dev build at the live `mallakkhamb` project.
