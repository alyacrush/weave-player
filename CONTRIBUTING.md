# Contributing

Use one focused branch and pull request per change. Explain the observed problem,
the resulting behavior and evidence from tests. Run `python scripts/check.py`.
Playback changes need live Firefox checks in addition to synthetic fixtures.
Keep original authorship notices and record new dependencies/assets and licenses.
Do not copy GPL code into this BSD-labelled codebase without an explicit licensing
review. TTV LOL PRO is a reference project, not an included dependency.

Never commit stream tokens, cookies, proxy credentials, raw Twitch playlists,
user crash logs, real stream captures, signing keys or store API secrets.
Use synthetic inputs and placeholders. Builds are unsigned and never uploaded
or published by the current CI workflow.

## Firefox checks

`python scripts/check.py` checks JavaScript syntax, English/Russian translations,
playlist parsing, worker format transitions, diagnostics, channel points and
reproducible packaging. The workflow also runs navigation and fMP4 playback tests
in Firefox with Playwright.

For browser tests, install Playwright 1.62.1 and its Firefox browser in a separate
directory. Set `PLAYWRIGHT_MODULE` to the absolute path of the installed
`playwright` package, then run from this repository

```sh
node tests/player-navigation.cjs
node tests/channel-menu.cjs
WEAVE_TEST_BROWSER=firefox node tests/playback.cjs
```

Before submitting a playback change, check a live stream in both player modes.
Verify quality and audio changes, replay, chat, resizing, fullscreen, middle-click
mute and links opened from the player menu. Automated fixtures cover only part of
this behavior.

## Paused experiments

The proxy prototype and its research remain in the draft
[Firefox quality proxy PR](https://github.com/alyacrush/weave-player/pull/2).
Resume that work separately from Firefox maintenance.

## Saved settings

Keep the Gecko ID `weave-player@alyacrush` and use `storage.local` for profile
preferences. Browser extension updates retain this storage. Removing the
extension or using a different Firefox profile is not an update.

Add settings with safe defaults. Keep existing keys, types and valid values;
when a key must change, migrate its value explicitly. Never clear profile
storage because the extension version or settings schema changed. Preserve
unknown keys so a newer version's preferences and local channel history survive.
Repair an invalid known value on its own. Storage clearing is reserved for an
explicit user reset or import action.

Run `tests/settings-migration.cjs` when changing persistence. Cover previous,
current, missing and future schema markers, custom theme values, navigation
placement, unrelated keys and channel history. Keep navigation choices in
settings exports; history must stay out of those exports and diagnostics.

## Channel status performance

The dedicated workflow compares actual menu and background scripts against
Firefox 2026.12.11.4 in isolated headless Firefox process trees. Run locally with
Playwright 1.62.1, its Firefox browser, ffmpeg and Linux /proc available:

```sh
WEAVE_BENCH_BASELINE=/path/to/2026.12.11.4 node tests/channel-status-bench.cjs
node tests/channel-status-live.cjs
```

The fixture mocks extension messaging/storage and Twitch HTTP, and uses the same
200-channel synthetic history and 320x180 video for both builds. It measures
feature overhead, not the full Twitch website or a user profile. RSS sums
resident sets and can double-count shared pages. CPU percentages refer to one
core. The separate anonymous live probe records actual endpoint compatibility;
an unavailable external service is not a deterministic test failure.
