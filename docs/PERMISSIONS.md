# ClearBrowse permissions

Every permission in `manifest.json` is listed here with its justification.
The build fails (`scripts/verify-dist.mjs`) if an unapproved permission appears.

| Permission | Why | Scope |
|---|---|---|
| `storage` | Persist settings, whitelist, filter-list metadata, and (in dev/unpacked builds) statistics in `chrome.storage.local`. Nothing leaves the device. | Required |
| `declarativeNetRequest` | Install/enable the static and dynamic rules that block ads and trackers. Requests no host access by itself. (Note: the manifest *key* is `declarative_net_request`, but the *permission* name is camelCase `declarativeNetRequest`.) | Required |
| `declarativeNetRequestFeedback` | Enables `onRuleMatchedDebug` session statistics in unpacked Chrome/Edge builds. Firefox does not implement this event, so the Firefox build omits this permission and listener. Packaged Chrome/Edge builds show "unavailable" instead of numbers. Counts never leave the device. | Chrome/Edge only |
| `alarms` | Wake the service worker hourly to check whether filter lists have expired and should be refreshed. | Required |
| `activeTab` | When the popup is opened, read the current tab's URL to display its hostname and to whitelist it. No access is retained after the popup closes. | Required |
| Host access `http://*/*`, `https://*/*` | The content script (cosmetic filtering) can only run on pages the browser grants access to. Blocking itself is done declaratively and does not use this access to read page data. | Required |

## Explicitly not requested

- **No `webRequest`** — statistics are exact only in unpacked Chrome/Edge builds
  (via `onRuleMatchedDebug`, enabled by `declarativeNetRequestFeedback` above;
  Firefox does not implement the event). Packaged builds state that exact
  statistics are unavailable rather than requesting broader permissions (like
  `webRequest` + host access) to approximate them.
- **No `tabs`** (beyond `activeTab`), **no `history`, no `cookies`, no `scripting`**,
  no remote-code hosts, no analytics endpoints.
- Filter lists are fetched over HTTPS from easylist.to (EasyList / EasyPrivacy) only.
  Requests include ordinary browser/network metadata and may include
  conditional list validators, but no page or user data is added.
