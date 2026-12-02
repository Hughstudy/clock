# Direct next-focus start

Follow-up to `fe1bc14` on 2026-12-02. The owner removed the intermediate **准备专注** action and requested matching updates to the PRD and interaction discussion.

## Behavior and scope

After either a manual or natural focus ending, the main clock immediately presents the next focus duration with its existing pencil/ruler. The blue **开始专注** button starts one new focus directly. There is no extra preparation click and no automatic start.

The previous session remains visible as **上一段计时 … · 已保存 / 尚未保存** in the status row. Editing either next duration cannot change this factual receipt. **计时休息** remains the quieter optional action, with its own duration pencil. The focus clock and rest label preview only their respective rulers.

This is a presentation and action-mapping change. No automatic `prepare` is dispatched; the existing result, saved-record recovery, short/long rest recommendation and cadence remain intact. The existing `startFocus` command already accepts the selected focus duration from this idle state. Held-press identity guards, confirmation-expiry handling, pending-save behavior, companion scenes and storage v12 are retained.

Current behavior and acceptance rules are maintained in the PRD. The [interaction research](../prd/22-timer-interaction-research.md) records the adopted scope, and the [current flow map](../prd/23-timer-current-flows.md) updates paths and click counts. UI45 and ACT-A10 retire only the extra action; “准备专注” may still name the idle state. Historical verification reports remain historical evidence.

## Verification

- `npm run check`: strict TypeScript and 578 tests across 43 files passed.
- `BASE_PATH=/clock/ npm run build`: production build and PWA generation passed, with the existing large-bundle warning.
- Focused production interaction checks: all 96 passed, with no runtime or console errors. Both manual and deadline endings expose editable next-focus time, retain the factual receipt, keep rest/focus previews separate and start exactly one new session with the selected duration.
- `npm run test:e2e`: the final exact aggregate command passed all fourteen browser suites in one run (exit 0), including 127 Focus checks, 141 all-scene control-visibility checks, persistence/update, Records/reading and the 96 refined checks. No runtime or console errors were reported.

Results were inspected at 375 px and 320 px with 125% text. At 320×568 with 200% text, the existing control-card scroll area keeps the receipt and both actions reachable; a real wheel scroll back to its top reveals the complete receipt. A screenshot taken after scrolling to the lower buttons is not evidence that the earlier receipt is missing.

The initial aggregate run exposed a stale scene-test assumption: a direct next start legitimately crossfades the old and new artwork for 220 ms, so an unscoped table lookup briefly found both drawings. The scene test now waits for the outgoing layer to detach before its geometric hit test. The original unique-table lookup, real touch and pose assertion remain; no application animation is changed. The corrected full scene suite passed independently before restarting the aggregate command.

Browser evidence uses Chromium 153.0.8010.0 on Linux and emulated viewports. It does not establish physical-device, installed-PWA, native-keyboard or real screen-reader acceptance.

## Publication

The authorized main publication uses a fresh remote-head check, a non-forced update and an exact comparison of local and uploaded Git trees. GitHub Actions, Pages deployment and the published interaction are verified separately from local checks.
