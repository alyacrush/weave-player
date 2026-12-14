# Weave privacy notes

These notes describe the Firefox test build with asynchronous quality checks.

## Watching a stream

Weave contacts Twitch to get stream details and playback tokens. These requests
include the selected channel and a device identifier. The player uses the
playback tokens to request playlists and video from Twitch and its media servers.

The standalone player reads the Twitch session and device cookies for the
current Firefox profile or container. If you sign in to Twitch, some Twitch API
requests use your Twitch authentication token. Twitch also handles sign-in and
messages in the chat panel. See the [Twitch privacy notice][twitch].

## Optional TTV LOL PRO compatibility

This setting is off by default. Weave requests the optional scripting permission
when you enable it and releases it when you turn it off. After playback
starts, Weave can request a guest playback token and a second list of stream
qualities through the Twitch page. The embedded player uses the current channel.
The standalone player uses one open Twitch directory tab in the same Firefox
window and cookie store. It prefers the tab that opened the player. The
directory page can see which channel you are watching. Weave does not open a
tab for this check. If no eligible page or recent list is available, the
player keeps its regular quality options.

If the page's network handler changes during the token request, Weave
requests a fresh token once. These requests include the channel name and
temporary random IDs. Weave omits cookies and does not pass your account
credentials to this code. The regular Weave requests described above still run.

The page and other scripts on it can see or change these extra requests.
TTV LOL PRO or another configured proxy can route them. The proxy can see
your IP address, destination servers and connection times. Its own privacy
policy and settings apply. Weave does not select a proxy or change routing
for video segments, chat or the rest of Firefox.

Weave checks whether Firefox reported a proxy for the extra quality list.
This does not identify which extension routed the request. After a successful check
in the embedded player, Weave keeps the list in memory for up to 15 seconds.
The standalone player can reuse it once for the same channel in the same tab.
Weave does not save that list or the guest token to extension storage.

## Settings and reports

Weave remembers the light or dark theme selected in the standalone chat. It
observes only the chat theme marker; it does not read chat messages for this feature.

Weave stores settings and channel history in this Firefox profile. Channel history
contains the channel name, avatar address, view count, last viewed time and
favorite status. A view is counted when playback starts, once per player page.
History is limited to 200 channels. Favorites appear first. Hiding the panel in
settings does not stop recording or erase history. History is excluded from
settings exports and diagnostic reports. Avatars load from Twitch image servers.

When the player menu opens, Weave checks Twitch for the live status of visible
channels. Only those channel logins are sent, without account cookies or an
OAuth token. Results are kept in a bounded memory cache for three minutes and
shared between player tabs. Failed checks remain unknown and have a short retry
cooldown. There is no periodic background polling. Statuses are not written to
disk. Hiding the avatar panel stops its status checks.

Weave does not send channel history to a developer service.

Weave stores settings in Firefox. Playback logs can contain stream URLs and
tokens. Keep raw logs out of GitHub issues.

The diagnostic export saves a JSON file on your device. It contains the report
format, Weave version, Firefox version, and report category. Weave has no
analytics service or automatic report upload. The extension does not send ad
event reports.

[twitch]: https://www.twitch.tv/p/en/legal/privacy-notice/
