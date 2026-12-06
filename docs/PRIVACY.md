# Privacy

Notidian is a Chrome extension that uses credentials you supply. It has no Notidian account, developer-operated backend, analytics, advertising, or telemetry.

## Data the extension handles

Notidian handles the following data depending on the feature you use.

- Source URLs, video identifiers, and Bilibili part numbers
- Transcript text and timestamps
- Video titles, channel names, descriptions, and durations
- Selected text, nearby context, and content you request to translate
- WeChat article text and metadata when you open an article in the reader
- Notes, highlights, and annotations you save
- Service settings, API keys, and the optional Notion token
- Cached transcript, summary, and translation results

## Where data goes

### Supadata

Notidian sends the canonical YouTube video URL to `https://api.supadata.ai` with your Supadata API key to retrieve native YouTube captions and timestamps.

### Bilibili and WeChat

Notidian fetches Bilibili video information and captions directly from Bilibili. Some requests use the Bilibili sign-in cookies already in your browser. The reader requests the WeChat public article URL you open without sending cookies.

### AI model services

The extension sends AI requests directly to the configured model endpoint, with DeepSeek V4 Flash as the default. Depending on the feature, a request can include captions, video metadata, text you selected and its context, or article excerpts for translation or explanation.

### Note sync

When you sync a note to Notion, the extension sends the generated note to the configured Notion parent page using your Notion token. Obsidian sync writes the generated Markdown to the clipboard and opens Obsidian with an `obsidian://` link.

Those services process data under their own terms, privacy policies, retention practices, and account settings. Do not send confidential, personal, or regulated content unless their terms and your obligations permit it.

## Local storage and retention

Notidian uses Chrome's local extension storage, not a Notidian cloud service.

- Service configuration and credentials are saved on the device in Chrome's extension storage.
- Saved notes remain until you delete them or remove/clear the extension's data. The extension keeps up to 100 notes.
- Recent transcript, summary, and per-segment translation cache entries are stored
  locally. The side panel keeps up to 20 video entries and expires them after 30 days.

Chrome extension storage is not a password vault. Anyone with sufficient access to your browser profile or device may be able to recover locally stored keys or content. Use scoped keys where providers support them, set spending limits, and rotate or revoke a key if the device or browser profile is compromised.

You can delete individual notes in Notidian. Remove the extension or clear its stored data from Chrome to delete local settings, keys, notes, and cache entries. To stop future use of a credential, revoke it with the service that issued it.

Use each connected service's controls to remove copies it already received.

## Permissions

Notidian uses Chrome permissions for these purposes:

- `sidePanel`: display the Notidian interface beside supported video pages.
- `storage`: store settings, keys, notes, and cached results locally.
- `tabs`: identify and interact with video tabs.
- `scripting`: coordinate the extension's YouTube page controls.
- YouTube host access: read the active video's URL and metadata and provide timestamp controls.
- Bilibili host access: read video information and captions, provide timestamp controls, and support embedded playback.
- WeChat host access: load public articles in the reader.
- Supadata host access: retrieve YouTube transcripts.
- DeepSeek host access: provide AI overviews, explanations, translation, and note polishing through DeepSeek V4 Flash.
- Notion host access: send notes to the Notion destination you configure.

Notidian does not use these permissions to monitor general browsing activity.

## No sale or advertising use

Notidian does not sell personal information, build advertising profiles, or share data with data brokers. It does not include analytics SDKs.

## Changes

Privacy-relevant changes will be documented in this file and in the repository history. Review updates before installing a new version.

## Questions

This repository does not provide a public support or issue channel. Review this policy, the source code, and each provider's documentation before using the extension. For a vulnerability or accidental secret exposure, follow the private process in [SECURITY.md](SECURITY.md).
