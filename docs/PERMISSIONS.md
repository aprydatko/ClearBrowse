# ClearBrowse permissions

Every permission in `manifest.json` is listed here with its justification.
The build fails (`scripts/verify-dist.mjs`) if an unapproved permission appears.

| Permission | Why | Scope |
|---|---|---|
| `storage` | Persist settings, whitelist, filter-list metadata, and (in dev/unpacked builds) statistics in `chrome.storage.local`. Nothing leaves the device. | Required |
| `declarativeNetRequest` | Install/enable the static and dynamic rules that block ads and trackers. Requests no host access by itself. (Note: the manifest *key* is `declarative_net_request`, but the *permission* name is camelCase `declarativeNetRequest`.) | Required |
| `declarativeNetRequestFeedback` | Enables `onRuleMatchedDebug` session statistics in the popup. Chrome/Edge only deliver these events to **unpacked** extensions, so in packaged/store builds the popup shows "unavailable" instead of numbers. No browsing data is collected or transmitted; counts never leave the device. | Required (see note) |
| `alarms` | Wake the service worker hourly to check whether filter lists have expired and should be refreshed. | Required |
| `activeTab` | When the popup is opened, read the current tab's URL to display its hostname and to whitelist it. No access is retained after the popup closes. | Required |
| Host access `http://*/*`, `https://*/*` | The content script (cosmetic filtering) can only run on pages the browser grants access to. Blocking itself is done declaratively and does not use this access to read page data. | Required |

## Explicitly not requested

- **No `webRequest`** — statistics are exact only in unpacked/development builds
  (via `onRuleMatchedDebug`, enabled by `declarativeNetRequestFeedback` above;
  the browser simply never fires it for packed installs). In production the UI
  states that exact statistics are unavailable rather than requesting broader
  permissions (like `webRequest` + host access) to approximate them.
- **No `tabs`** (beyond `activeTab`), **no `history`, no `cookies`, no `scripting`**,
  no remote-code hosts, no analytics endpoints.
- Filter lists are fetched over HTTPS from easylist.to (EasyList / EasyPrivacy) only.
  Only the list contents are downloaded; no user data is sent with those requests
  beyond the browser's ordinary request headers.
