# Channel status performance — 2026.12.11.5

Measured on 11 December 2026. This is a controlled feature-overhead comparison, not a full Twitch website benchmark.

## Results

The warm-open median increased by 3 ms; p95 was unchanged. The difference in median process CPU time for 40 opens was 40 ms, approximately 1 ms per open in this fixture. That CPU estimate includes browser/video work and measurement noise, not just status JavaScript.

| Metric | Before: 2026.12.11.4 | After: 2026.12.11.5 |
|---|---:|---:|
| Cold menu paint, ms | 14 | 13 |
| Warm open median, ms | 24 | 27 |
| Warm open p95, ms | 32 | 32 |
| CPU time for 40 warm opens, ms | 2060 | 2100 |
| Closed-menu CPU, percent of one core | 11.25 | 11.41 |
| Process-tree median RSS, MiB | 1043.4 | 1026.9 |
| Menu DOM elements | 187 | 193 |
| Status POSTs on first open | 0 | 1 |
| Status POSTs on 40 warm opens | 0 | 0 |
| Status POSTs while closed | 0 | 0 |
| POSTs for two simultaneous fresh players | 0 | 1 |

The lower median RSS is not evidence of a memory saving. Individual ranges overlap; startup/allocator variation is larger than a small status cache. This run cannot isolate an exact feature heap cost or prove the absence of a long-session leak. RSS sums resident sets of the Firefox process tree and can double-count shared pages. It is not the memory figure of one tab.

## Network and resource bounds

- Cold open for six visible avatars: one POST, 278 request-body bytes and 199 response-body bytes (477 combined). HTTP headers, TLS and connection setup are excluded.
- Each channel result stays fresh for three minutes. Expiry alone starts no request. A later open refreshes expired results. Newly visible uncached channels can require another batch.
- Simultaneous requests for the same channels share a background operation. A batch is limited to 32 logins.
- Failure or ambiguous data stays unknown. A 30-second cooldown limits repeated failures.
- Background and per-player caches each retain at most 200 entries in RAM. Statuses are not written to storage.local. Closing the menu starts no further checks; a request already in flight may finish.
- Six visible avatars added six span elements. No dedicated worker, WebSocket or polling interval was added.
- The unsigned package grew from 806179 to 814104 bytes: 7925 bytes, about 7.7 KiB.

## Actual endpoint check

A separate anonymous query for two public channels returned HTTP 200 and 2 valid states. It took 151.2 ms, with 118 request-body bytes and 171 decoded response-body bytes. This confirms compatibility from that runner at that time, not typical network latency or availability.

No account cookies or OAuth token were used. The A/B fixture used a controlled 40 ms HTTP delay; badge readiness was about 116 ms including fixture messaging and UI scheduling. Do not present that badge time as a real-network measurement.

## Method

- Three isolated runs per build, interleaved before/after, after/before, before/after.
- Identical synthetic 200-channel history, six visible avatars and a muted looping 320×180 video. No user profile, real history, chat messages or stream tokens.
- Actual menu, navigation, history, background and status-cache scripts. Extension messaging/storage boundaries and Twitch HTTP were mocked.
- A five-second closed-menu interval and 40 warm opens per run. Paint timing is contextmenu dispatch to double requestAnimationFrame, not completion of an opening animation.
- CPU comes from Linux /proc counters and includes the test video. Percentages refer to one logical core. Memory is process-tree RSS.
- Table entries are medians of three per-run values. The p95 entry is the median of per-run p95 values. Small differences are not statistically established regressions.

Six isolated Firefox process trees, three alternating paired samples; each has the same 200-channel synthetic history, muted looping 320x180 video, 5-second closed-menu interval and 40 warm opens. Actual menu/history/status/background scripts; extension messaging and storage boundary mocked. Twitch HTTP is a controlled 40ms fixture. RSS sums process resident sets and can double-count shared pages. CPU percent is percent of one core, not the whole machine. No full Twitch React page or user profile is measured. Timings use contextmenu to double requestAnimationFrame, not animation completion. Payload bytes exclude HTTP/TLS overhead.

Environment: Firefox 153.0, Node v22.23.5, Linux x64, 4 allocated logical cores, AMD EPYC 7763 64-Core Processor, 15.6 GiB total RAM.

Baseline: `bb7562880ba41cd04f3e6680794333d9126b5a73`. Candidate workflow merge ref: `63c8954a7b2ab39f071d38e1e215e181074a2b29`.

[Measurement run](https://github.com/alyacrush/weave-player/actions/runs/48687096670) · [Raw samples and probe](channel-status-2026.12.11.5.json) · [Benchmark script](../../tests/channel-status-bench.cjs)

Reproduction instructions are in [CONTRIBUTING](../../CONTRIBUTING.md).
