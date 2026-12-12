# Whale Focus

**Shared learning:** the [learning and experience map](docs/learning/README.md) collects character research, dialogue analysis, source notes and practical writing lessons. Use it to find evidence and examples; adopted product decisions remain in the PRD. Product-learning notes and original Chinese copy exercises retain Chinese.

**Companion copy, November 23:** the [current 239-entry catalog](docs/prd/09-encouragement.md) adds specific interests, independent small stories and concise transitions. See [editorial lessons](docs/learning/companion-language/07-catalog-rewrite.md) and [verification](docs/verification/companion-copy-rewrite.md).

**Current product documentation:** [番茄是个番茄 — PRD map](docs/prd/README.md) (v37, November 6, 2026). Start with the product overview, then follow the map to behavior, UI, data, acceptance, character, dialogue and the code bridge. This is the maintained product source; earlier handoffs remain historical snapshots. The split and new dialogue candidates do not change the application or establish full product acceptance.

The November 2 PRD v35 increment introduced the current Focus controls and Records navigation. Focus keeps timing and thought controls in stable groups, results require explicit preparation before another start, and encouragement has a category reader with saved favorites. Records offers four views, full-history thought search, month selection and 20-item pages. Snapshot v8 preserves earlier data and adds quote favorites. See the [v35 scope](docs/plans/INTERACTION_V35_PLAN.md) and [verification](docs/verification/interaction-v35.md).

The implementation baseline `e6daa66` contains the supplied 2026-10-29 PRD v3 handoff and
the blue companion integration. This includes start, pause/resume, manual early
ending, actual-time history, participation at start, and recovery from the saved
deadline. On 2026-10-29 the user requested committing and pushing this baseline
and the English workstream plans. Check [GitHub Actions](https://github.com/Hughstudy/clock/actions)
for deployment results. This publishes the current prototype; the planned P0
features below are not yet complete.

The user selected a soft, round blue creature with expressive arms for the
working prototype. Home uses original rough.js artwork, short event-driven
gestures, quiet focus and reduced-motion poses. Final artwork, product name and
brand assets remain open. Thought capture and draft recovery are implemented. Full persistent cottage/world interactions, independent authored chapters and completion-qualified story collection, backup/restore/clear UI and final branding remain pending.

The English [PLAN.md](PLAN.md) is the current review draft: it records the PRD
gaps, proposed choices, shared interface and integration order. Work is split into
the [Animation Plan](docs/plans/ANIMATION_PLAN.md) (art, poses, contact and motion)
and [Main Logic Plan](docs/plans/MAIN_LOGIC_PLAN.md) (timer, thoughts, records,
rewards, persistence and functional screens). Main logic provides read-only
results and permitted cues; animation never changes time, saved data or rewards.
Both can be developed independently against the agreed interface. The approved
2026-10-31 refinement is implemented: eleven immediately available scenes, shared
rounded-hand contact poses, progress-based activity development, C2-P4 and snapshot v8.
See [animation verification](docs/verification/animation-refinement.md).
See [AGENTS.md](AGENTS.md) for
engineering and collaboration rules. The [supplied handoff](docs/handoff-20261029/README.md),
[PRD v3](docs/handoff-20261029/番茄钟_产品PRD_v3.md) and
[register snapshot](docs/handoff-20261029/番茄钟_开发协作.md) are historical source
references, preserved in their original language; no cloud register has been
updated. Engineering plans and reports use English. The user-requested product documentation in `docs/prd/` retains Chinese, including the original product language and copy. This does not change the application's UI language.

Tap **开始专注** to start the displayed time. Tap the digits or the pencil to adjust the length on the ruler. Applying the new value returns to preparation. Pause and choose **给我一句鼓励** to hear from the companion in a speech bubble and optionally favorite its words. Reading stays open while the timer changes.

Tap **潮汐呼吸** to follow six breaths in one minute. The tide rises for four seconds and falls for six. When a focus session ends on screen and saves successfully, the companion offers the same guide. Choose **好呀** to begin, **先不用** to dismiss, or start the next focus immediately. Only starting a guide creates a rest session. Pause, continue or end it at any time.

Tap **海浪声** at the top left during a guide to hear the rising and receding waves. You can also use **设置 → 声音 → 潮汐呼吸海浪声**. The app remembers this choice independently of the end chime. Both start off. [The surf is synthesized locally](docs/verification/tide-sound.md) without downloaded audio or microphone access.

Open **记录 → 全部记录** to revisit a focus session or a rest. The illustrated keepsake opens the original entry. The timeline groups memories and thoughts by date, and the compact statistics count saved focus sessions only. In **生活场景**, choose an activity picture to see the sessions behind it. For example, the paper boat leads back to times the companion folded paper. The room’s furniture is initial scenery.

A mobile-first Pomodoro-style focus timer built with React 18, TypeScript,
Vite and rough.js. Early and full endings receive equal supportive feedback.
Actual time excludes pauses, includes sub-minute sessions, and is saved locally.
The first-use default is 25 minutes. A one-off selection leaves the configured default intact.
During focus or a longer break restored from an earlier version, tap the countdown to set the remaining minutes. The breathing guide has a fixed length. Adjusting a paused timer keeps it paused. History retains the time already spent in the same session.

See [PLAN.md](PLAN.md) for scope, invariants and acceptance checks, and
[AGENTS.md](AGENTS.md) for architecture rules.

## Develop

Requires Node.js 20.19+ for the web app (CI uses Node 24). The iPhone tooling (Capacitor 9) needs Node.js 24+ and Xcode 27+.

```bash
npm ci            # install from the lockfile
npm run dev       # dev server at http://localhost:5173/ (service worker disabled)
npm test          # unit and architecture tests (Vitest)
npm run test:e2e  # production browser checks (requires Playwright Chromium)
npm run typecheck # strict TypeScript, including a DOM-free check of src/logic
npm run build     # typecheck + production build into dist/
```

Preview the production build under the same subpath GitHub Pages uses:

```bash
BASE_PATH=/clock/ npm run build && BASE_PATH=/clock/ npm run preview
# open http://localhost:4173/clock/
```

`npm run icons` redraws `public/favicon.svg` from Whale-chan's face and
regenerates the PNG install icons from it. A test fails if the SVG drifts from
the drawing data.

## iPhone app

The iPhone app wraps the same build with Capacitor; see the [iPhone app plan](docs/plans/IOS_APP_PLAN.md).
Its bundle has no service worker or legacy install icons, and the GitHub Pages build is unchanged.

```bash
npm run ios:sync  # typecheck, build dist-native/ at base / and copy it into ios/
npm run ios:open  # open the Xcode project, then run it on an iPhone simulator or device
```

## Code structure

Use the [code map](docs/CODE_MAP.md) to find the right module before editing. It explains dependency direction, the snapshot modules, Records browsing and checks to run.

| Path | Responsibility |
| --- | --- |
| `src/logic/` | Pure transitions, queries, snapshot validation/migration/merge, and deterministic drawing geometry |
| `src/adapters/` | Browser storage, Web Locks, time/calendar, sound and lifecycle |
| `src/hooks/` | App coordination, input recovery, semantic feedback and saved views |
| `src/hooks/records/` | Book projection, navigation/return and writing coordination |
| `src/screens/`, `src/components/` | Screen composition and reusable presentation; Book views live in `components/records/book/` |
| `src/contracts/` | Focus, favorites and read-only main-to-animation contracts |
| `src/data/app-spec.json` | Validated runtime defaults, bounds and chart configuration |
| `src/data/companion-spec.json`, `src/data/scene-*.ts` | Current blue companion artwork, motion and scene copy |
| `src/test/fixtures/legacy-icon.json` | Build-only source for the retained install icon; not loaded by the app |
| `scripts/lib/browser.mjs` | Shared browser selection for all production checks and review tools |

## Deploy

`.github/workflows/deploy.yml` deploys on every push to `main`: it installs
from `package-lock.json`, runs the tests, builds with the repository's Pages
base path (from `actions/configure-pages`), and publishes `dist/`.
One-time setup: in the repository's **Settings → Pages**, set **Source** to
**GitHub Actions**.

## Data and updates

- All data lives in one versioned snapshot under the `whale-focus:snapshot`
  key. Unreadable or partially invalid data is copied to a
  `whale-focus:snapshot:backup:<timestamp>` key before anything is replaced;
  if no copy can be made, the original is left untouched.
- Snapshot v10 retains each ended rest by session ID alongside focus history. Older versions kept at most the last identifiable rest. Migration preserves that evidence and leaves an unknown original date, break kind or ending reason unspecified. Earlier migrations retain legacy focus IDs, totals and dates.
- Start, pause, resume and end write immediately under a short lock. A running
  session continues while the page is hidden or closed, capped at its saved
  deadline. Reopening settles at most that one session, silently. A paused
  session stays paused. There is no reliance on an unload event or background
  execution, and no guarantee of a locked-screen alarm.
- The UI distinguishes saving, saved, pending, memory-only and read-only.
  Failed writes keep memory state and retry; a process killed before a write
  succeeds cannot recover that unsaved change. Browser data eviction/clearing
  can remove local history. No cloud backup is implied.
- Writes need the Web Locks API; without it, saved data is shown read-only.
- Service-worker caches are namespaced `whale-focus`; cache cleanup never
  touches saved progress.
- When a new version is deployed, the app offers a reload between sessions
  only after checking current inputs, pending writes and the latest shared timer state. A newer-schema read-only fallback can update without rewriting protected data.

## Current verification

See the [interaction bug review](docs/verification/interaction-bug-review.md) for the latest corrections, the [Records structure verification](docs/verification/records-structure.md) for the latest refactor and the [November 6 structure report](docs/verification/code-structure.md) for the earlier cleanup and the [phone layout and room verification](docs/verification/companion-first.md) for the November 3 changes and the [v35 interaction report](docs/verification/interaction-v35.md) for the earlier increment. Physical-phone and screen-reader acceptance remain open.

## Credits

Whale-chan is a fan-made, non-commercial character inspired by the Chinese
community's DeepSeek Whale-chan (character designs by Bilibili artists
ZipZipPipe and 上善无形). She is drawn in code from the shapes in
`src/test/fixtures/legacy-icon.json`; no fan artwork is included in this repository.
This project is not affiliated with or endorsed by DeepSeek.

The blue creature in `src/data/companion-spec.json` is new original procedural artwork, separate from the retained legacy character and install icons. Its named parts, palette, poses and animation timings are validated and cached; animations cannot change time or saved records.

## Animation review and keyframes

The workbench in `preview/animation` supports exact contact scrubbing, normal/slow playback and interruption fixtures. Catalogue and contact sheets share the production renderer; regenerate them with `python3 docs/plans/assets/build-storyboards.py`.

```bash
node scripts/animation-review.mjs
node scripts/record-scene-motion.mjs
SCENE_BROWSER_CHANNEL=chrome npm run test:e2e
```

These commands use isolated browser profiles and print their artifact directory. Set `ANIMATION_REVIEW_OUTPUT`, `ANIMATION_VIDEO_OUTPUT` or `SCENE_E2E_OUTPUT` to retain results at a chosen path. Desktop browser evidence is separate from physical-phone acceptance.
