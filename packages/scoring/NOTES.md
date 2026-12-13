# Scoring rules: differences from the current site

The module ports the rules in the old `app.js` (`calculateScores`, `getQualifiers`,
`isHangingEligible`, `getTeamStandingsHtml`, the overall-championship block in
`displayFancyResults`, and the declare logic in the lock handler). These are the places
where the old site was inconsistent or fragile, and what the new module does.

| # | Old behaviour | New module | Status |
|---|---|---|---|
| 1 | Past-results / player-record ranks (`computeCompetitionRanks`) always add Hanging, even for groups without it, and use the max team size (default 6) for team totals. The live page uses Hanging eligibility and the "best N" setting (default 5). | One rule everywhere: Hanging only if eligible, team total = best N. | Matches live page |
| 2 | Live leaderboard sorts equal totals with no tie-breaker (order is arbitrary). Only qualifiers use the tie-breaker. | Leaderboard uses the same tie-breaker as qualifiers. Equal score **and** tie-breaker share a rank (1, 2, 2, 4). | Confirmed by Mrugank 2026-12-13 (leaderboard and medals use the tie-breaker) |
| 3 | 4-judge score with a blank superior mark gives a NaN tie-breaker, which breaks sorting. | Blank superior counts as 0; the scoring console will require it. | Fix |
| 4 | Scores compared as raw floats, so 8.300000001 beats 8.3. | Compared at 3 decimals, as displayed. | Fix |
| 5 | Overall championship pools boys and girls of one age group into a single best-N, so a club's girls can be pushed out by its boys. | Each age group + gender counts separately (best child team, best N), then everything is added up per club: boys plus girls of all age groups. | Confirmed meaning with Mrugank 2026-12-13 |
| 6 | Aadhaar numbers collected at registration. | Not collected. | Decided 2026-12-13 |

## Free-plan design (2026-12-13)

Mrugank chose to stay on the free Spark plan, so there are no Cloud Functions. Firestore rules
enforce permissions, locks, format, qualification and audit. Two checks the rules cannot do
are done in the app only: Hanging eligibility per age group, and max team size at registration.
Organisers and admins are trusted for those, and every change they make is in the audit log.
