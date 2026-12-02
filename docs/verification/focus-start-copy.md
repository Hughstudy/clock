# Focus-start copy restoration

Follow-up to `cbb62ea364643846b79ac612dd423f1cf19d618f` on 2026-12-02. The owner accepted the current interaction and reported missing companion text after repeatedly starting new focus sessions.

## Reproduction and cause

The baseline production build still contains the 239-entry catalog and enables node encouragement by default. In an isolated browser context, the first saved focus start displayed a visible STA phrase. A second genuine start 10.86 seconds later displayed no phrase; a third start 30.97 seconds after the first did. All three starts had distinct session IDs and their own participation entries. A returning-ready RET greeting also suppressed an immediately following focus-start phrase. The reproduction reported no console or runtime errors.

The shared 30-second automatic-copy cooldown was suppressing new starts. This is separate from the existing behavior where the controls and automatic phrase step aside after about four seconds of untouched running time.

## Scope

Only a genuine, saved `focus-started` event bypasses the prior automatic timestamp. It still requires enabled node copy, eligible content and an available surface. Persistence, event deduplication, hidden or covered surfaces, requested-reader priority and restoration rules remain in force. A rejected duplicate start or countdown tick cannot draw another phrase or create another session.

An eligible STA selection still advances `lastAutomaticAt`. Immediate END, ZER, BRK and RET events remain subject to the usual shared interval; suppressed phrases never queue for later replay. Random selection still excludes the previous phrase in the same pool. The content catalog, accepted controls, four-second step-aside behavior, animation, timer and storage model are unchanged.

Current PRD language rules and acceptance cases now describe this narrow exception. Historical reports and editorial research retain their original observations.

## Local verification

- Focused feedback and host tests: 100 passed across two files. The added host case performs three rapid start/end cycles, checks distinct saved sessions and records, and verifies duplicate-start/tick silence and subsequent ending cooldown.
- `npm run check`: strict TypeScript and all 579 tests across 43 files passed.
- `BASE_PATH=/clock/ npm run build`: production build and PWA generation passed, retaining the existing large-bundle warning. Output includes `index-C0dUm4K8.js` and unchanged `index-ChlIVJyN.css`.
- `node scripts/verify-companion-language.mjs`: all 235 production-flow checks passed, with no console or runtime errors. The existing 220 checks remain; 15 additions cover three genuine starts inside 30 seconds, visible non-repeating STA lines, stable tick behavior, one record per ended session, no delayed ending replay, RET followed immediately by STA, and automatic-copy-off with explicit encouragement still available. Existing coverage includes 320/375/430 px layouts, 200% text, reading and error behavior. The second rapid-start screenshot was inspected.
- `python scripts/check-prd-docs.py`: 26 PRD documents, 13 learning documents, 792 local links, 610 explicit anchors, 48 dialogue candidates and all 239 runtime lines passed. `git diff --check` passed. A separate source review found no blocking regression.

Browser verification uses Chromium 153.0.8010.0 on Linux with emulated viewports. It does not establish physical-device, installed-PWA, native-keyboard or real screen-reader acceptance.

## Publication

Local verification, GitHub Actions and the published page are separate checks. Publication uses a fresh remote-head comparison, a non-forced update and an exact comparison of local and uploaded Git trees. The existing main workflow runs all fourteen browser suites before Pages deployment; a fresh live smoke check verifies rapid new-start copy after publication.
