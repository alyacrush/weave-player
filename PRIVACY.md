# Weave privacy notes

These notes describe the Firefox code in this revision of Weave Player for Twitch.

## Watching a stream

Weave contacts Twitch to get stream details and playback tokens. These requests
include the selected channel and a device identifier. The player uses the
playback tokens to request playlists and video from Twitch and its media servers.

The standalone player reads the Twitch session and device cookies for the
current Firefox profile or container. If you sign in to Twitch, some Twitch API
requests use your Twitch authentication token. Twitch also handles sign-in and
messages in the chat panel. See the [Twitch privacy notice][twitch].

## Optional TTV LOL PRO compatibility

This setting is off by default. When you enable it, Weave asks Firefox for
permission to run the guest check and hide tabs. When you turn it off, Weave
cancels pending checks and releases those two permissions. This build also
requests Firefox container support at installation. Firefox can enable the
container feature for your profile even if the guest check is off.

After playback starts, Weave can request a guest playback token and a second
list of stream qualities. The embedded player uses the current channel page.
In regular windows, standalone players can share one hidden, muted Twitch
directory tab in a temporary Firefox cookie store. Weave keeps each stream's
guest requests separate. It does not share the temporary tab across user
cookie stores. A hidden tab makes a real visit to Twitch and can appear in
Firefox history. The tab always opens the same address,
`https://www.twitch.tv/directory?weave=quality-check`. This address contains no
channel name, playback token or unique identifier. Firefox may still record
each visit. Weave does not read or delete Firefox history.

Weave blocks video downloads on the covered Twitch media
domains in its own tab. Standalone checks are off in private windows.

**Use an open Twitch directory tab** is a separate choice, off by default.
If you enable it, Weave first looks for a loaded background Twitch directory
in the same window and cookie store without an active player. Scripts there
can see the channel name and guest requests. Weave does not navigate, hide,
mute, filter or close that tab. If no suitable directory is available,
Weave uses its temporary tab.

Weave closes its temporary tab after five idle seconds or when the last
related stream stops. It removes the empty container. It leaves the tab
alone if you reveal it. A browser crash or forced extension shutdown may
interrupt cleanup.

If the page's network handler changes during the token request, Weave
requests a fresh token once. These requests include the channel name and
temporary random IDs. Weave omits cookies and does not pass your account
credentials to this code. The regular Weave requests described above still run.

A timed-out check can repeat once. When you use a temporary tab, the
background extension can keep up to eight anonymous guest playback tokens
and signatures in memory for up to five minutes, even after you close the
player. Reuse ends at least a minute before the reported expiry and is
limited to the same Firefox cookie store, channel and live broadcast.
Each check requests a new quality list and verifies the proxy route.
Embedded players and existing directory tabs never use this cache.
Disabling compatibility, removing the optional permissions or changing
Twitch login cookies clears it. Weave can request a fresh token if Twitch
rejects a cached one, when a higher quality is close to expiry or if its
playlist fails during playback.

The page and other scripts on it can see or change these extra requests.
TTV LOL PRO or another configured proxy can route them. The proxy can see
your IP address, destination servers and connection times. Its own privacy
policy and settings apply. Weave does not select a proxy or change routing
for video segments, chat or the rest of Firefox.

Weave checks whether Firefox reported a proxy for the extra quality list.
This does not identify which extension routed the request. Weave does not
share the list across players or save it or the guest token to extension
storage.

## Settings and reports

Weave remembers the light or dark theme selected in the standalone chat. It
checks the chat theme marker without reading messages for this feature.
If you enable automatic Channel Points bonus claims, Weave clicks the
bonus button when it appears on Twitch. This setting is off by default.

Weave stores settings and channel history in this Firefox profile. Channel history
contains the channel login and display name, avatar address, view count, last viewed time and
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

Playback logs can contain stream URLs and
tokens. Keep raw logs out of GitHub issues.

The diagnostic export saves a JSON file on your device. It contains the report
format, Weave version, Firefox version, and report category. Weave has no
analytics service or automatic report upload. The extension does not send ad
event reports.

[twitch]: https://www.twitch.tv/p/en/legal/privacy-notice/
