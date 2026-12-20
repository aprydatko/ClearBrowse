# ClearBrowse Privacy Policy

This document describes ClearBrowse's data practices. It is not legal advice.

Effective: 2026-12-20

## Summary

ClearBrowse blocks advertisements and trackers locally in your browser.
ClearBrowse operates no analytics and does not collect browsing history.
Settings and whitelist entries are stored on your device. Exact request
statistics are available only in unpacked Chrome/Edge builds and stay local.

## What ClearBrowse stores locally

Using your browser's local extension storage (`chrome.storage.local`), only
on your device:

- **Settings** — protection on/off, ads/trackers/cosmetic toggles, and theme.
- **Whitelist** — hostnames you choose to exempt from blocking.
- **Filter-list data** — the public filter lists downloaded from
  easylist.to (EasyList/EasyPrivacy), converted blocking rules, cosmetic
  selectors, and download metadata (timestamps, sizes, rule counts).
- **Statistics (unpacked Chrome/Edge builds only)** — exact blocked-request
  counts (totals, per-website counts for up to 500 sites, 90 days of daily
  totals) are recorded only in unpacked Chrome/Edge installs. Firefox does not
  implement the matched-rule debug event, and packaged builds record **no**
  request statistics at all.
  Statistics never leave the device and can be erased anytime from
  Settings → Statistics → Reset statistics.

## What leaves your device

- Ordinary HTTPS requests to **easylist.to** to download/update the public
  filter lists, on a schedule (hourly checks; downloads when a list's
  published expiry passes) or when you click "Update filter lists now".
  ClearBrowse sends no browsing history, site URLs, or settings with these
  requests. The list server and network providers can still receive ordinary
  connection metadata, such as your IP address.
- There are no analytics endpoints, crash reporters, sync services, or
  publisher-operated data collection servers.
- If you click the optional Ko-fi support link in Settings or the popup, your
  browser opens Ko-fi's website. Ko-fi's own privacy policy applies to any
  activity there; ClearBrowse does not load Ko-fi scripts or send data in the
  background.

## Permissions

Each permission and its justification is documented in
`docs/PERMISSIONS.md`. In short: storage (local settings), declarative net
request (blocking rules), alarms (update schedule), activeTab (the current
site shown in the popup), declarativeNetRequestFeedback (unpacked Chrome/Edge
statistics only; absent in Firefox and inert in packaged builds), and host
access for the content script that applies cosmetic hiding rules.

## Third-party lists

EasyList and EasyPrivacy are independent community projects published at
easylist.to under their own terms. ClearBrowse downloads only their public
filter text; it does not execute any code from them.

## Children, retention, changes

ClearBrowse is a general-audience browser utility. Local data persists until
you reset statistics, clear extension storage, or uninstall the extension
(uninstalling removes all of it). We will update this policy before changing
any data practice, with a new effective date.

## Contact

Arthur Prydatko

Email: artyrpridatko@gmail.com
