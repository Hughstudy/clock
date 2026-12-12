# Tidal breathing sound

Reviewed on 2026-12-12, following the [guide integration](tidal-breathing.md).

## Source and timing

[The synthesis code](../../src/adapters/tide-wave.ts) generates all waveform samples on the device. Three seeded noise streams pass through separate filters for low water movement, the incoming shore wash and finer foam. A smooth envelope and slower variations change their relative strength. The streams start at different offsets on subsequent breaths. The stereo fields share some signal to keep the low layer centered.

The implementation uses no third-party recordings, loops, music, voice, audio libraries or external sound services. No microphone or media download is needed. There is no prerecorded soundtrack in the web or native package. This provenance applies specifically to the new surf effect.

The envelope uses the same [rhythm](../../src/data/tide.ts) as the visible tide. As the guide counts four seconds in, the shore wash rises and brightens. During six seconds out, the low water recedes and the spray trails off. All three sources have a scheduled end at the remaining duration. An independent fader softens interruptions. Audio has no path to start, extend or settle a timer.

## Operation

- The guide's top-left 「海浪声」 control and 「设置 → 声音 → 潮汐呼吸海浪声」 share the optional v12 preference `tideSoundEnabled`. Its initial value is false, including when an older snapshot already enabled the end chime. No schema conversion or new audio permission record is needed.
- A local gesture unlocks playback for one session ID. A saved choice applies to the next local guide start or resume. Pause, end and mute release the graph. Settings and Records quiet it. Returning to the same visible guide can seek to the current phase. Hiding the document, reloading or opening a passive second tab requires a fresh local gesture to hear it again.
- Blocked playback keeps the guide running and offers a retry. A late audio permission response cannot start a discarded session. Reduced motion is independent of the sound choice.

## Checks

- TypeScript and 597 unit tests passed, including v12 compatibility, independent concurrent preference writes, interruption, rejected audio, seeks and six complete envelopes.
- The [production sound checks](../../scripts/check-tide-sound.mjs) use a Web Audio analyser before a muted test output. They cover actual nonzero samples, independent settings, keyboard and touch, resume position, a passive tab, reloading, navigation, end, the companion invitation and denied playback recovery. Passed in desktop Chrome 158.0.8127.109 and WebKit 26.5, including WebKit on the native bundle. The combined refinement script passed 136 checks in Chrome.
- Ten phone and landscape layout cases per engine covered widths from 320 to 844 CSS pixels, 125% and 200% text, and simulated Chrome safe insets. The sound control met the 44 px target, cleared the clock and received the test taps.
- A full 60-second, 24 kHz stereo offline render in each engine had six swells with a maximum absolute sample of 0.236 or less on a scale of 1. The sound is procedurally generated. The exported listening copies remain outside the app.
- A real-time minute on the native web bundle in WebKit ran one graph with three sources. Every crest had at least three times the peak amplitude of its first and last seconds. Output returned to zero at expiry, with one 60,000 ms rest saved and no browser errors.
- The native bundle was synchronized to the iOS project. Desktop results do not establish speaker or headphone balance, silent mode, interruptions or operation on a physical iPhone. See the [native release review](tidal-breathing.md#iphone-release-readiness).
