# Tidal breathing, interaction and motion review

Reviewed on 2026-12-12 against main at `1ed247fd7cd1a644ef8ed74c1afd2fbf9e90af75`. The initial fast-forward pull was already current. This report covers the implementation and local checks. The Pages workflow separately checks the pushed revision. An iPhone release is still pending.

## User journey

- [RULE-REST](../prd/02-features.md#rule-rest) replaces the separate break preparation, break pencil and configurable break lengths on the active screens. 「开始专注」 remains the primary action. 「潮汐呼吸」 shows its fixed minute visibly and through an accessible description.
- A manual or natural focus ending saved while Focus is visible asks 「要一起调息一分钟吗？」 above the companion. The clock, next start and navigation stay available. When space is tight the card holds the question. 「先不用」 and Escape dismiss it. A reload, previous result, passive sync or unsuccessful save does not issue a fresh invitation.
- 「好呀」 and the persistent entry dispatch the same short break command. The optional guide uses the original session ID, start, pause, deadline and rest history. It cannot increment focus totals. Waiting does nothing. Ending early records actual rest. A late return can settle only that session.
- The chosen rhythm is four seconds in and six out, six times without a hold. The sun and waves move on separate paths and a circular ripple scales uniformly. The main view computes phase and seconds from remaining time. The animation seeks after an interruption and cannot advance the clock. Reduced motion retains the static seascape, phase text and time. The single application live region announces phase changes.
- Snapshot v12 remains unchanged. A previous short break with initial and current targets both exactly 60 seconds also shows the guide. Longer, adjusted-to-other-length and long-break timers retain their original controls and deadlines. Existing historical records, stored duration fields and cadence survive the change.

## Findings and changes

| Finding | Correction and evidence |
| --- | --- |
| An authored reading turn pulled the left arm past its normal reach. Closing and transferring the bookmark made both palms jump. | Release the sheet earlier, follow the near edge and split the cover handoff at the spine. The sampled left-arm maximum fell from 69.77 to 41.79 drawing units. Both arms remained below the 43.5 limit. |
| A 25-minute reading session advanced a visible page in 250 ms steps. | Interpolate within its 4.5-second turn, bounded by the last time reading. Outside that window the renderer can sleep. The sampled 60 Hz page-corner step fell from 25.56 to 0.88 drawing units. |
| The drinking hand swung too quickly across the saucer. | Route it under the shoulder, then lower the cup vertically for the final contact. The sampled return step fell from 6.57 to 2.92 drawing units. |
| The ruler had no straightforward touch cancellation. | An outside press and release cancels the preview and consumes the tap. Keyboard and assistive controls also offer cancellation. |
| Resizing a compact note caused a WebKit observer loop. | Coalesce the note's resize-driven positioning in the next frame and cancel it on close. Rechecked all four affected portrait sizes. |
| Date filtering could reopen the month picker on Back. Typed text could diverge from the applied search without an indication. Erased drafts could be hard to retire. | Return to the filtered list, show the applied term, treat whitespace as browsing and allow deliberate draft switching. Checked focus restoration, combined filters, drafts, IME and keyboard interactions. |
| A speech bubble could look active while a tap reached the companion. Its hidden measuring copy could widen the page. | Give the invitation its own pointer handling. Put the accessible version first on small reading layouts and suppress the extra box. Verified button hit tests and horizontal bounds. |
| Unsupported spring functions could drop transitions on older engines. | Supply bounded cubic Bézier fallbacks and select the existing sampled curves through a feature query. |

## Verification

- Node 26.13.1. TypeScript and 587 tests in 44 files passed. The PRD checker validated 26 product documents and 822 local links.
- All fourteen production scripts in `npm run test:e2e` passed locally across individual runs and targeted reruns in Chrome 158.0.8127.109. The refinement suite included 126 checks, with six breaths, refusal, reload, fourth focus, stale tabs, legacy breaks, 44 px controls, note recovery and error checks. The card and room suite passed 141 checks. The iOS design suite passed 194 Chrome and 190 WebKit 26.5 checks.
- The separate layout sweep checked invitations and guides at 320, 375, 390 and 430 CSS px, text up to 200%, short landscapes and a wide layout in both engines. Chromium simulated hardware insets. The two invitation buttons received the intended hits with zero horizontal overflow. The dedicated guide flow also passed in WebKit.
- Ran the native web bundle for a full minute in desktop WebKit with a real clock. Six inhales and six exhales aligned with low and high tide. The 3,600 observed frame intervals had p95 18 ms and maximum 21 ms, with no interval above 50 ms. Phase text updates on the regular 250 ms display refresh. One 60,000 ms rest was stored on expiry. No page or console errors occurred.
- Reviewed 88 arm poses across all eleven activities. The animation review passed 425 checks. A 5-second desktop F4 sample measured 301 intervals with p95 16.8 ms. A focused production replay sampled 962 intervals over the two F3 turns and closing, with p95 16.7 ms and maximum 33.4 ms. The chapter was entered via a time offset. One concurrent run had two long frames at 83.3 and 133.3 ms. The repeat did not reproduce them. These desktop measurements cannot establish phone frame pacing, battery use or sustained 25-minute performance.
- The Pages build used `/clock/` for the manifest ID, scope and start URL and precached 50 entries. The native bundle at `/` omitted PWA registration, manifest and legacy install icons. All 34 files matched their copies in the iOS public directory after `npm run ios:sync`. The property list and Xcode project passed `plutil -lint`. Vite still warns about the main chunk exceeding 500 kB.
- A desktop Chrome preview of the root-only bundle requested an implicit `/favicon.ico` and received 404. The native package intentionally excludes web icons. The Pages production flow includes the icons. No shipping icon has been approved for iPhone.

## iPhone release readiness

The [iPhone app plan](../plans/IOS_APP_PLAN.md) remains at the shell stage. The immediate blockers and next checks follow in order.

1. Xcode 27.2 and the iPhoneOS SDK are on disk. The selected toolchain points to Command Line Tools. Even with the full Xcode developer directory selected for the process, SDK and simulator commands stopped at the unaccepted Xcode license. The developer must review the agreement and finish setup. No native compilation, signing, simulator launch or physical iPhone test is claimed.
2. Validate the actual Capacitor origin, Web Locks, secure context, keyboard, safe areas, VoiceOver and motion preferences offline. Without Web Locks the current store stays read-only. The code still uses web storage. [Capacitor's storage guidance](https://capacitorjs.com/docs/guides/storage) describes the risk of eviction. Implement and test durable storage, migration and a safe transaction path. Review the timing of commands retried after failed lock acquisition separately from already-applied writes. Full backup, replacement and clear remain open.
3. Add native lifecycle and local notification adapters for locked-screen completion. Verify permission denial, changes to remaining time, pause, resume, cancellation and a cold launch after expiry. Browser deadline recovery and the foreground chime cover only part of this work.
4. Implement the opt-in Screen Time shield, its bypass and removal on pause, end, expiry and rest. Validate entitlement status for the app and relevant extensions under [Apple's Family Controls process](https://developer.apple.com/documentation/FamilyControls/requesting-the-family-controls-entitlement). No shield targets are present in this build.
5. Confirm the product name, bundle ID, original icon, distribution destination, signing team and privacy materials. Test install, update and relaunch on a physical phone before distribution.
