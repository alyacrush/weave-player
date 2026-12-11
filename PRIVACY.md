# Weave privacy notes

These notes describe the Firefox build 2026.12.11.5.

## Watching a stream

Weave contacts Twitch to get stream details and playback tokens. These requests
include the selected channel and a device identifier. The player uses the
playback tokens to request playlists and video from Twitch and its media servers.

The standalone player reads the Twitch session and device cookies for the
current Firefox profile or container. If you sign in to Twitch, some Twitch API
requests use your Twitch authentication token. Twitch also handles sign-in and
messages in the chat panel. See the [Twitch privacy notice][twitch].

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
