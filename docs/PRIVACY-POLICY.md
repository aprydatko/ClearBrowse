# ClearBrowse Privacy Policy

This document describes ClearBrowse's data practices. It is not legal advice.
The public-facing HTML version is [`privacy-policy.html`](privacy-policy.html);
keep both versions consistent when updating this policy.

Effective: 2026-12-20

## Summary

ClearBrowse blocks advertisements and trackers locally in your browser.
ClearBrowse operates no analytics and does not transmit browsing history.
Settings and whitelist entries are stored on your device. Unpacked Chrome and
Edge builds can also store local aggregate blocked-request statistics;
Firefox and packaged builds do not record those statistics.

## What ClearBrowse stores locally

Using your browser's local extension storage (`chrome.storage.local`), only
on your device:

- **Settings** — protection on/off, ads/trackers/cosmetic toggles, and theme.
- **Whitelist** — hostnames you choose to exempt from blocking.
- **Filter-list data** — converted blocking rules and cosmetic selectors
  derived from the public EasyList/EasyPrivacy text, plus download metadata
  (timestamps, validators, expiry, and rule counts). Raw response text is
  processed in memory during updates and is not saved in extension storage.
- **Active-tab hostname** — the popup reads the current tab URL to display
  its hostname and support whitelisting. It is processed locally and stored
  only if you choose to whitelist the site.
- **Statistics (unpacked Chrome/Edge builds only)** — exact blocked-request
  counts (totals, per-website counts for up to 500 sites, 90 days of daily
  totals) are recorded only in unpacked Chrome/Edge installs. Firefox does not
  implement the matched-rule debug event, and packaged builds record **no**
  request statistics at all.
  All-time totals persist until reset. Statistics never leave the device and
  can be erased anytime from
  Settings → Statistics → Reset statistics.
- The content script reads the page hostname to apply matching cosmetic
  selectors. Page content is not sent to a remote service.

## What leaves your device

- Ordinary HTTPS requests to **easylist.to** to download/update the public
  filter lists, on a schedule (hourly checks; downloads when a list's
  published expiry passes) or when you click "Update filter lists now".
  Conditional requests may include the list's ETag or Last-Modified value.
  ClearBrowse sends no browsing history, page URLs, settings, whitelist, or
  statistics with these requests. The list server and network providers can
  still receive ordinary connection/request metadata, such as your IP address.
- There are no analytics endpoints, crash reporters, sync services, or
  publisher-operated data collection servers.
- If you click the optional Ko-fi support link in Settings or the popup, your
  browser opens Ko-fi's website. Ko-fi's own privacy policy applies to any
  activity there; ClearBrowse does not load Ko-fi scripts or send data in the
  background.
- The static policy website contains no analytics, tracking pixels, external
  fonts, or third-party scripts. When hosted through GitHub Pages, GitHub may
  process visitor request and security metadata under its privacy notice.

## Permissions

Each permission and its justification is documented in
`docs/PERMISSIONS.md`. In short: storage (local settings), declarative net
request (blocking rules), alarms (update schedule), activeTab (the current
site shown in the popup), declarativeNetRequestFeedback (unpacked Chrome/Edge
statistics only; absent in Firefox and inert in packaged builds), and host
access for the content script that applies cosmetic hiding rules.

The extension does not request `webRequest`, history, cookies, or account
permissions.

## Third-party lists

EasyList and EasyPrivacy are independent community projects published at
easylist.to under their own terms. ClearBrowse downloads their public filter
text and converts supported rules; it does not execute scripts or code from
the lists. See [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md).

## Children, retention, changes

ClearBrowse is a general-audience browser utility. Local data persists until
you reset statistics, clear extension storage, or uninstall the extension
(uninstalling removes all of it). We will update this policy before changing
any data practice, with a new effective date.

## Contact

Arthur Prydatko

Email: artyrpridatko@gmail.com
