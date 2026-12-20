# Firefox AMO compatibility

This note records Firefox-specific build behavior and the AMO findings
investigated on 2026-12-20.

## Firefox manifest

`npm run build:firefox` produces a Firefox-only manifest through
`scripts/prepare-browser.mjs`:

- `browser_specific_settings.gecko.id` is `clearbrowse@aprydatko`. This is a
  stable email-form identifier using the existing publisher handle; it is not
  a contact email address.
- `data_collection_permissions.required` is `["none"]`. Source inspection
  confirms that page URLs, browsing activity, settings, and statistics are not
  transmitted. The extension requests public EasyList/EasyPrivacy files from
  `easylist.to` without user or page data. Ordinary connection metadata, such
  as an IP address, may be visible to the list server and network providers;
  this is described in the privacy policy.
- Firefox uses `background.scripts` rather than the Chromium service-worker
  manifest entry, and omits the Chromium-only `minimum_chrome_version` and
  `declarativeNetRequestFeedback` permission.

These settings are added only to Firefox output. Chrome and Edge continue to
use their existing manifests and debug-statistics permission.

## DNR debug event

Firefox does not implement
`declarativeNetRequest.onRuleMatchedDebug`. The target build sets a compile-time
Firefox flag in `vite.background.config.ts`; tree-shaking removes the listener
from the Firefox background bundle. The Firefox manifest also omits
`declarativeNetRequestFeedback`, and Firefox statistics are reported as
unavailable. Chrome and Edge retain unpacked-build statistics.

`scripts/verify-dist.mjs` checks that the Firefox bundle contains no reference
to `onRuleMatchedDebug`, while Chromium bundles retain the debug-statistics
listener.

## Coin-miner linter warning

The AMO linter warning points to `rules/trackers.json` rule **5713**:

```json
{"id":5713,"priority":1,"action":{"type":"block"},"condition":{"urlFilter":"/coinhive.min.js"}}
```

The rule is a request-blocking filter, not executable JavaScript. Its source is
the EasyPrivacy list at
[`easyprivacy.txt`](https://easylist.to/easylist/easyprivacy.txt), which is
also recorded in [`baseline-report.json`](baseline-report.json). The committed
baseline was generated from EasyPrivacy version `202612112350` on
2026-12-12. The upstream list places `/coinhive.min.js` next to
`/coinimp-cache/*`; its network section also contains third-party blocking
rules for mining-related domains such as `coinimp.com`.

The warning is a known heuristic false positive: addons-linter issue
[#1643](https://github.com/mozilla/addons-linter/issues/1643) explains that
the linter flags the string `coinhive` because coin miners are prohibited.
ClearBrowse blocks that script path and does not include, load, or execute a
miner. The rule is retained because removing it would reduce filtering
coverage. It is not rewritten or hidden to bypass the linter; the warning is
reported for AMO review.

## Remaining Firefox checks

Passing the build and linter does not replace browser testing. Before claiming
store readiness, install the packaged ZIP in Firefox and test startup, static
and dynamically updated filtering, popup/settings behavior, whitelist changes,
and filter-list updates. Firefox DNR behavior must be verified in a real
Firefox release. The coin-miner warning should be disclosed to AMO reviewers.
