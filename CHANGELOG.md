# Changelog

## 2027.1.2.1

Changes since 2027.1.1.1

- Retry a timed-out TTV LOL PRO quality check once after 2.5 seconds while playback continues.
- Reuse an anonymous guest token for up to five minutes in memory when reopening the same broadcast in a standalone player with a temporary tab. Check the proxy route and playlist again on each visit.
- Renew access to the active higher quality when live playlists align. Keep the current stream if renewal fails and respect manual quality changes.
- Limit reuse of regular playback links to the earlier of 15 minutes or one minute before token expiry.

## 2027.1.1.1

Changes since 2026.12.22.2

- Standalone TTV LOL PRO checks allow more time for slow responses when no other player is waiting. A guest request timeout no longer appears as a temporary tab failure. Playback continues at the current quality.
- Seeking into a gap during replay now moves to available video in the requested direction and preserves pause and playback speed.
- Concurrent fMP4 segments can share an initialization request. Cancelling one segment leaves the request running for the others.
- Keep parallel downloads running when a segment returns HTTP 404 or 410.
- Report processing time for the current video segment in both fMP4 and MPEG-TS streams.

## 2026.12.22.2

Changes since 2026.12.15.3

- Choose one to four channel columns in **Extra features**. The default is two. The menu shows only full rows and hides empty columns.
- Each menu command has its own icon. The menu keeps your theme and opacity.
- Press **F1** to browse five help topics. **What’s new** now covers only Weave releases.
- Find the installed version, privacy details and credits on the redesigned **About Weave** page.
- Open **Diagnostics** without interrupting playback. Close the local report with **Esc** or the close button. Playback errors still open the recovery screen.
- Temporary quality checks use one Twitch directory address, labeled **Weave – Quality check**. Firefox can still record visits. Existing history and tabs you opened yourself stay unchanged.

## 2026.12.15.3

Changes since 2026.12.11.5

- The Twitch menu editor now fits small windows. Open **Customize menu** from **Twitch sections** or **Extra features**. Your saved shortcuts stay in place.
- Optional **TTV LOL PRO compatibility** checks for higher quality after playback starts. **Best** switches automatically when a higher quality is available. A manual selection stays in effect.
- Standalone players share one temporary Firefox tab for up to three simultaneous checks. Weave closes it after five idle seconds or when the last related stream stops.
- You can allow Weave to use an open Twitch directory in the same window and Firefox container. Both options are off by default. See the [privacy notes](PRIVACY.md) for permissions and guest requests.

## 2026.12.15.2 (test build)

- Match the quality list to its Firefox network event even if the list arrives first. Allow up to 500 ms for a missing event while the video keeps playing. Keep the original quality if Firefox cannot confirm the proxy.
- Cancel the check when the temporary tab closes. Release the slot for the next stream.

## 2026.12.15.1 (test build)

- Check each standalone stream in a temporary Firefox container. Allow two checks at a time. No open Twitch tab is required.
- Show **Best** in the quality selector. Keep a manual choice when a higher quality becomes available.

## 2026.12.14.3-async (test build)

- Start playback before checking for additional qualities. Keep manual quality choices and verify the higher playlist before switching. Favorites open directly in the standalone player.
- In standalone mode, use an existing Twitch directory tab in the same Firefox window and container. A quick switch from embedded mode can reuse its result once for 15 seconds. Without either, playback continues normally. No extra tabs open.

## 2026.12.14.3 (test build)

- Wait for the Twitch player surface before preparing a standalone launch with TTV LOL PRO. Check the current channel after in-page navigation and refresh the guest token once if the page fetch handler changes during that request.
- Open favorites via Twitch when standalone compatibility is enabled. Keep the compatibility help and installation link in a disclosure that cannot widen settings.

## 2026.12.14.2 (test build)

- Add optional TTV LOL PRO compatibility under Extra features. Open a channel on Twitch to try it in either player mode. Weave keeps its regular quality list if Firefox does not confirm proxy use, the stream differs, quality options are lost or the first media playlist fails.
- This setting is off by default. It requires the Firefox scripting permission. No proxy is bundled. The feature does not guarantee a particular resolution or remove ads from video segments.

## 2026.12.14.1

- Fix clipped menu settings. Open the same editor from Twitch sections or Extra features. Choose a location for each link in one click. On small screens the list scrolls while the Back button stays visible.

## 2026.12.11.5

- Show live/offline/unknown indicators on visible channel avatars. Check on menu open, batch requests and share a three-minute in-memory cache across player tabs. No periodic polling or disk writes for statuses.

## 2026.12.11.4

- Reduce the player menu dimensions, text and avatars by about 12%. Keep original theme colors and opacity.
- Show All categories in the main menu by default. Preserve saved navigation choices.

## 2026.12.11.3

- Stop sending a second generic diagnostic after a reported worker media failure, so the end-of-stream check can finish. Genuine unexpected worker errors still produce diagnostics.

- Use nine equal-height menu rows with separate icon, text and shortcut columns. Keep All channels in the main menu.
- Move secondary Twitch navigation into a submenu and news into About Weave. Keep all inherited actions available.
- Let users place each Twitch navigation link in the main menu, the submenu, or hide it. Preserve saved preferences and unknown storage keys during settings migration.
- Preserve the original theme colors and opacity. Fit the avatar rail to complete rows.

## 2026.12.11.2

- Fit the player menu to its content, wrap long labels in small windows and use the same font for menu actions. Shorten the diagnostic report label.
- Remember the chat theme selected on the standalone player page and restore dark mode when reopening chat.

## 2026.12.11.1

- Show frequent channels and pinned favorites beside the player menu. Store history locally, up to 200 channels. The panel can be hidden in settings.
- Open channel clips on Twitch without launching Weave.
- Use clear loading, pause and stop symbols with English and Russian labels.
- Check whether a stream ended or changed before showing an fMP4 format error. Keep format errors when Twitch does not confirm the end.

## 2026.11.25.1

- Use the Weave PNG icon in extension metadata and on the About page.

## 2026.11.21.1 — Firefox release candidate

- Remove ad event reports and automatic channel points clicks.
- Keep diagnostic exports local. Stop collecting hardware details for reports.
- Read only the two Twitch cookies used by the standalone player.
- Replace inherited player icons with Lucide icons.

## 2026.11.19.5 — Firefox preview

- Choose Weave on the Twitch channel page or on a separate player page.
- Keep Twitch chat beside the video in either mode.
- Resize the embedded player when the Twitch layout changes.
- Open Twitch menu links in a new tab from the embedded player.
- Use Firefox 140 or later. Mozilla signed this build for self-distribution.

## 2026.11.14.4 — Twitch toolbar icon

- Replace the old 5 in the Twitch toolbar with the Weave W.

## 2026.11.14.3 — Menu closing and branding

- Keep the context menu at the pointer until its closing transition finishes.
- Use Weave branding in tooltips, help and tab titles, and remove old store links.
- Use a help icon for the About link and preserve upstream attribution.

## 2026.11.14.2 — Player context menu

- Open the right-click menu below the pointer and keep it within the player.

## 2026.11.14.1 — Weave development preparation

- Independent name, maintainer metadata, ID and original W icon.
- Remove legacy HTTP crash/feedback submission; manual local allowlisted report.
- Disable upstream version checks; redirect upstream project links to local About.
- Add provenance, notices inventory, contribution guide and release blockers.
- Add deterministic packaging, checks and GitHub CI configuration.
- No change intended to the fMP4 media pipeline. New UI not yet owner-verified.

## 2026.11.13.1 — fMP4 test checkpoint

- Add unencrypted H.264/AAC fMP4, EXT-X-MAP loading and init cache.
- Preserve TS playback, reset initialization on format changes/discontinuities.
- Handle METHOD=NONE without an encryption error.
- Owner confirmed previously failing streams, quality switching and audio mode.
- Replay panel appeared after waiting; insufficient buffered history is a plausible
  explanation for the initial absence, not a log-proven root cause.

## 2026.6.21 — imported upstream base

Original Alternate Player by Alexander Choporov (CoolCmd), imported from supplied XPI.
