# Focus interaction refinement

Implementation and local verification on 2026-12-02. The owner approved the reviewed interaction and explicitly requested committing it to GitHub while preserving newer remote work.

## Integration scope

The workspace was fast-forwarded from `f576a02` to remote main `6ba11e4` before applying the interaction changes. This retains the newer pause-only tools, active remaining-time editing, scene journal and reading chapter. No timer reducer, storage format, migration, story resource, companion artwork or animation source is changed; snapshot v12 remains.

- Preparation exposes **专注 / 休息**. Each opens a compact horizontal ruler from the existing pencil. The original clock previews the selection; the ruler has only ticks and a confirmation mark, without a second minute summary or numeric field. Preparation never starts the timer by itself.
- Rest has one adjustable 1–90 minute preparation range. The existing short/long phase remains an internal compatibility and recommendation detail. Switching away from an unedited 15-minute long-rest suggestion and back preserves both its duration and phase. Result pages retain actual completed focus time and expose a separate rest pencil.
- Record and encouragement actions are compact single-line buttons inside the newer pause-only tool surface. Marker, tool reopening, resume, journal access and remaining-time editing retain their existing behavior.
- The Focus note removes the repeated title, normal character count, draft explanation and linked-note list. It retains writing, close, **回顾 / 收好**, input validation, save failures and conflict recovery. Closing preserves the draft; reopening resumes it; confirmed persistence still owns successful save completion. The full Records editor retains its existing controls.
- Note, preparation ruler and end confirmation have transparent backdrops. The note uses available space without moving the companion; on enlarged text it can cover inactive timer controls to keep the clock and companion visible. Its internal scroll area supports short or keyboard-compressed viewports.

## Local evidence

The production app was served at `/clock/` and exercised with Playwright against Chromium **153.0.8010.0** on Linux. Screens are emulated CSS viewports. All fourteen browser suites passed across the final aggregate run and its corrected tail. The aggregate command passed its first eleven scripts, then found an obsolete note-close button name in `verify-focus-step-aside.mjs`. After updating those two selectors, scripts twelve through fourteen passed as one sequential chain. This is not a claim that the original local aggregate invocation exited successfully; GitHub CI repeats the exact complete command on the committed source.

| Check | Result |
| --- | --- |
| `npm run check` | Strict TypeScript and 578 tests in 43 files passed. |
| `BASE_PATH=/clock/ npm run build` | Production build and PWA generation passed. Vite retains the existing large-bundle warning. |
| Refined interaction regression | 74 checks: separate preparation values, rest bounds, preserved long-rest suggestion, confirmation/cancel, draft/review/save, stable companion, 320/375/430 widths, 200% text, transparent backdrops and text contrast. |
| Full Focus interaction regression | 127 checks, including pointer/touch/keyboard ruler input, active remaining-time editing, stale tabs, write failure/retry and timer notices. |
| Panel and navigation regressions | 332 panel checks and 43 iOS navigation checks, including short/landscape views, simulated keyboard, focus restoration, draft protection and browser history. |
| iOS design emulation | 194 checks, including 100%/200% text, portrait/landscape, safe-area fixtures, unchanged timer controls and night-scene contrast. |
| Persistence and update regressions | 21 persistence and 13 update checks; delayed receipts, retry, cross-tab state and active-session update protection retained. |
| Companion and scene regressions | 220 companion-language checks; 148 app, 30 touch-fixture and 67 scene checks. |
| Records and journal regressions | Records companion (13 checks including 1,000/10,000-item fixtures), Records pages, eleven scene journals and reading-chapter checks passed. |
| Control visibility and interaction regression | 141 step-aside checks across every scene; 81 interaction checks covering draft switching, IME, recovery and 320/375/430 widths at 100%/200% text. |

The new [refined interaction script](../../scripts/check-refined-interactions.mjs) is included in `npm run test:e2e`. Existing scripts were adapted to the new accessible controls and user journeys; their timer, persistence, journal and reading assertions remain. Removed numeric-field assertions apply only to the intentionally removed preparation field; the active remaining-time editor retains its numeric entry and validation coverage.

Local screenshots and JSON reports are produced under `.preview/refined-interactions`, `.preview/v35-interactions`, `.preview/v35-panels` and `.preview/ios-design`. Visual review confirmed the compact ruler and note, including an unobstructed clock/companion and reachable 44 px close/save controls at 320×568 with 200% text.

The final screenshot pass corrected the enlarged-layout phase text inheriting white night-scene ink on cream paper, and made the new mode labels follow scene ink. The refined suite was rebuilt and rerun after this color-only adjustment: night mode labels measured 5.42:1 and 4.52:1 including inactive opacity; enlarged phase text measured 8.29:1. Ruler and note backdrops were transparent without blur.

## Limits and publication

This run does not establish physical iPhone/Android, installed PWA, native software keyboard or real screen-reader behavior. Existing device acceptance remains open. Browser emulation and simulated keyboard geometry are not device evidence.

Publication uses a normal main push after a fresh fetch; no force push or replacement of newer remote features is authorized. GitHub Actions repeats unit tests and the full browser suite before the `/clock/` Pages build. [Workflow results](https://github.com/Hughstudy/clock/actions) and deployment are checked separately from the local results.

The command-line checkout had no GitHub push credential, so the connected GitHub API published the commit using a non-forced update with the previous head as an explicit lease. Remote tree `836892a4af459ae01cfcb55fcefa8afa1819bca1` exactly matches the locally validated tree. The initial published commit is `62367cc` and retains parent `6ba11e4`.

The [first CI run](https://github.com/Hughstudy/clock/actions/runs/46864305819) passed unit tests and the first six production browser scripts, then stopped in the persistence suite while clicking a retired reader control. A normal local Chromium run reproduced the same timeout: the head-positioned reader had correctly moved the same quote to its visible card reader, but Playwright kept waiting on the hidden, still-mounted old button. The follow-up changes only the test: after verifying this exact same-quote layout change, it resolves the visible close control again and performs a normal hit-tested click, then verifies dismissal. Unrelated failures remain failures; no forced click or product-layout change is used. The initial run skipped Pages deployment.

The corrected persistence suite passed three consecutive complete local runs, each with 21 checks and no browser errors. Syntax, documentation and whitespace checks passed. The follow-up contains only that verification script and this report.

The [second CI run](https://github.com/Hughstudy/clock/actions/runs/46866331990) passed those persistence checks and all first eleven scripts. Its scene-geometry matrix then encountered an invalid synthetic snapshot: a randomly selected F3 reading session retained its story binding after the fixture changed its activity to F1. The application correctly repaired `timer.session.reading`, reported that repair and kept the controls visible. A forced F3 source reproduced the exact notice. The fixture now removes its unrelated reading binding when replacing the activity and asserts that no repair/pending-save attention is present. The 4.3-second clock advancement, 1.5-second wait, every scene/viewport and all geometry assertions remain unchanged. Application reading, repair and control-visibility behavior are unchanged.

With the corrected fixture, the forced-F3 regression passed all 33 activity/progress combinations at 1024×768 without browser errors. Temporary diagnostic code and the restricted viewport were removed before publication; the full original scene matrix remains in CI.
