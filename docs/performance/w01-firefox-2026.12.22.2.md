# W-01 · Ready segments in Firefox 153

**Keep the current policy for now.** Immediately appending a ready segment prevented a long pause when delivery recovered. With sustained undersupply, it delayed the first pause and increased total time stalled in both repeats at each tested rate. That fails the requirement to improve recovery without making sustained undersupply worse.

[GitHub Actions run 51283206523](https://github.com/alyacrush/weave-player/actions/runs/51283206523) · [36 individual results](w01-firefox-2026.12.22.2.csv) · [Release source](https://github.com/alyacrush/weave-player/blob/74f2c4891a87bc86d6e9790344d01b77d9b52b3a/addon/player.js#L3594-L3607)

## Observations

Total stall time in milliseconds per trial, in execution order. Each scenario ran in its own job. A uses the release guard. B disables only that guard in the in-memory copy. The last column is mean B minus mean A. Positive values mean more time stalled with immediate writes.

| Scenario | A1 | B1 | B2 | A2 | Difference (ms) |
|---|---:|---:|---:|---:|---:|
| steady · every 2 s | 7557 | 0 | 0 | 7624 | −7590.5 |
| recovery · delivery catches up | 3196 | 0 | 0 | 3093 | −3144.5 |
| historyGap · gap behind playhead | 7562 | 0 | 0 | 7625 | −7593.5 |
| burst · five ready within 480 ms | 5 | 0 | 0 | 4 | −4.5 |
| late · second ready at 3.2 s | 8793 | 8720 | 8717 | 8726 | −41 |
| ample · 1.1 s initial reserve | 0 | 0 | 0 | 0 | 0 |
| measured60 · supplied 60 fps timing | 0 | 0 | 0 | 0 | 0 |
| slow2010 · every 2.01 s, 60 segments | 7574 | 8042 | 8041 | 7562 | +473.5 |
| slow2100 · every 2.10 s, 100 segments | 15626 | 16915 | 16922 | 15322 | +1444.5 |

- With steady delivery, A held the first ready segment for 485 and 482 ms. Both first appends completed within 1 ms of submission. The player reached the end of the buffer, paused and waited for its 8.5 s refill target. B submitted both first segments within the same clock tick and kept playing.
- At 2.01 s, B first stalled 92.46 s into both trials. A one-minute observation would have missed the stall. At 2.10 s both policies stalled twice per trial. B moved the first pause from about 0.48 s to 10.48 s.
- Across 920 timed segments there were no media or page errors. Firefox counted 4 dropped frames out of 24,990 for A and 2 out of 25,979 for B. These counts are too small to establish a frame-rate advantage.
- The short gap between variants in the late scenario is within scheduling variation. Delivery timestamps differed from the schedule by up to 241 ms across the suite. A few milliseconds between media events need not indicate a visible freeze.

## Protocol

Test commit `bd48f7b8e230875d0e63ce140fd9af4432a9753d` uses the unchanged add-on from `74f2c48`. The [workflow](../../.github/workflows/w01-firefox.yml) runs headless Firefox on Linux with Playwright 1.62.1. FFmpeg generates two-second H.264/AAC fMP4 segments at 320×180. Each trial starts in a fresh page after a seek and playback warm-up. All four trials in a job use the same bytes and planned arrival times.

The [adapter](../../tests/w01/player.cjs) extracts the player closure, live event handlers and frame timing rule. It supplies settings, a ready queue and stubs for unrelated services. Firefox owns playback, MediaSource, eviction, SourceBuffer and media events. The [trial](../../tests/w01/trial.js) records delivery time, delay to appendBuffer, time to updateend, stall intervals from waiting or pause to playing, and playback quality counters. Duplicate pause notifications within a stall count once. The measurement ends at least 800 ms after the final scheduled delivery with the queue drained and playback running. It excludes warm-up and final starvation.

The ordinary fMP4 case starts near 0.5 s with no measured maximum frame duration, giving a 1.05 s guard. The 60 fps control explicitly supplies 16.67 ms and starts near 0.54 s, above its 0.467 s threshold. The fMP4 parser itself leaves sample duration unknown. Frame rate alone does not determine the guard. The history gap omits the third warm-up fragment. The remaining cases use ten measured segments each unless indicated above.

The CSV records times in ms. `firstMs` is the first queue delay, `queueP95` and `appendP95` are per-trial nearest-rank percentiles. `firstStall` is blank when uninterrupted. `initialMs` and `remainingMs` describe the reserve at the start and end. The nine JSON artifacts on Actions retain the per-segment traces for 14 days.

## Reproduction and limits

From the repository root with FFmpeg (libx264 and AAC), Node.js 24 and Playwright installed as in [Contributing](../../CONTRIBUTING.md), run `node tests/w01/run.cjs steady`. Substitute any scenario name from the table. The output is `dist/w01-<scenario>.json`. A successful job means the series completed, including playback and ordering checks. No performance threshold is asserted.

Two trials per variant describe these synthetic schedules. They do not measure how often a Twitch viewer encounters them. The experiment starts at the ready-segment boundary and does not exercise a live CDN, the full extension UI or real network requests. Separate local Firefox smoke checks in a top-level page and an iframe switched 320×180 to 480×270, entered replay, sought while paused and while playing, and paused again in both variants. These checks are outside the timed series.

A follow-up could test whether the recent rate of delivered media can distinguish a recovering stream from sustained shortage. Keep the 2.01 s and 2.10 s trials long enough to observe late stalls and include variable delivery before considering a release change.
