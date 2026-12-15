# Weave Player for Twitch

<img src="assets/weave-mozilla-icon.png" alt="Weave logo" width="80" height="80">

Weave is a live Twitch player for desktop Firefox 140 and later. It lets you
adjust buffering and replay the part of a stream already in the buffer.

[Install from Firefox Add-ons](https://addons.mozilla.org/firefox/addon/weave-player-for-twitch/)

Available in English and Russian.
The store link installs Mozilla’s latest approved release. Newer changes in
`main` can be available in the source before they reach the store.

## Watch a stream

Open a live channel on Twitch. Use the mode controls next to **W**, or right-click
**W** to cycle through the modes. On a live channel, left-click **W** to launch
the selected mode. In **Off** mode, Twitch keeps its own player.

- **Player on Twitch** replaces the video player and keeps Twitch chat on the channel page.
- **Standalone Weave page** opens the stream on its own page. Use the chat button to show Twitch chat next to the video.
- **Off** keeps the Twitch player.

Right-click the video to open the player menu. The left column shows frequently
watched channels. Click a star to pin a channel above the others. You can hide
this column in settings. **Channel clips** opens the channel’s clips on Twitch
with Weave disabled for that page. **All categories** appears in the main menu by default;
other Twitch links are under **Twitch sections**, and news is under **About Weave**.
Use **Customize menu** in **Twitch sections**, or the player settings, to place
each Twitch link in the main menu, keep it in the submenu, or hide it. Your
choices are stored in this Firefox profile and retained when Weave updates.
The menu keeps the colors and transparency of your selected player theme.
Avatar dots show live, offline or unknown status. Checks happen when the menu
opens, only for visible channels, with a three-minute cache and no background polling.

On the standalone page, Weave remembers the dark theme selected in the Twitch
chat settings when you close chat or open another channel.

## Stream quality

**Best** selects the highest available quality by default. Choose a specific
quality to keep it even if a higher option appears.

Weave works on its own. If you also use [TTV LOL PRO](https://addons.mozilla.org/firefox/addon/ttv-lol-pro/),
you can enable **TTV LOL PRO compatibility** in **Settings → Extra features**.
This option is off by default. Allow the requested permissions and open a
stream. Weave starts playback, then checks once for higher quality. Open
**How quality checks work** to see the result.

The embedded player uses the current channel page. Standalone players can
share one muted, hidden Twitch tab in a temporary Firefox container. Weave
checks up to three streams at once. It closes the tab after five idle seconds
or when you stop the last related stream. Firefox may alert you the first
time Weave hides a tab.

To try an existing tab first, select **Use an open Twitch directory tab**
under **How quality checks work**. This option is off by default. Scripts
in that tab can see the channel name and guest requests. You can leave chat
and all other Twitch tabs closed. Quality depends on the stream and proxy.

## Privacy

Weave keeps settings, channel history and diagnostic reports on your device.
It has no analytics service or automatic report upload.

Weave connects to Twitch and its media servers for playback. Twitch handles
sign-in and chat. Automatic Channel Points bonus claims are optional and off by
default. See the [privacy notes](PRIVACY.md) for details.

## Development installation

For development, open `about:debugging#/runtime/this-firefox`. Select
**Load Temporary Add-on…**, then select `addon/manifest.json`. Firefox removes
the temporary installation when it restarts.

## Build and test

Use Python 3.12 or later and Node.js 22 or later.

```sh
python scripts/check.py
python scripts/build.py
```

The build writes an unsigned `.xpi` and its SHA-256 checksum to `dist/`.
See the [channel status measurements](docs/performance/channel-status-2026.12.11.5.md)
for a comparison of versions 2026.12.11.4 and 2026.12.11.5.

## Repository layout

- `addon/` contains the Firefox extension and its bundled source and license files.
- `scripts/` builds and checks the extension.
- `tests/` contains regression tests and synthetic media fixtures.
- `assets/` contains the Mozilla listing icon.
- `docs/PROVENANCE.md` records the origin of the code.

Chrome development and store publication ended on 22 November 2026. The
[legacy Chrome branch](https://github.com/alyacrush/weave-player/tree/legacy/chrome-mv3)
preserves its source, build scripts and tests. Firefox is the maintained version.

## Report a problem

Open an [issue](https://github.com/alyacrush/weave-player/issues) with your Weave
version, Firefox version, player mode, and the steps to reproduce the problem.
Keep cookies, playback URLs, and raw logs out of issues. See the
[security reporting guide](SECURITY.md).

## Credits

Weave is an independent fork of
[Alternate Player for Twitch.tv](https://addons.mozilla.org/firefox/addon/twitch_5/)
by Alexander Choporov (CoolCmd). See the [BSD 3-Clause license](LICENSE) and
[third-party notices](THIRD_PARTY_NOTICES.md).
