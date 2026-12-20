# Debugging ClearBrowse in Edge (manual diagnostics)

Use these steps to isolate *why* blocking may or may not happen, without
changing the extension. Order matters: registration → settings → known-good
request → known-gap request.

## 1. Local baseline audit (no browser needed)

```bash
npm run check:baseline
```

Reports invalid rules (bad enum values, duplicates, missing anchors — things
Edge rejects), action/shape distribution, and whether well-known ad/tracker
domains have any rule at all in the bundled baseline.

## 2. Is the ruleset registered and enabled?

In Edge: `edge://extensions` → ClearBrowse → **Inspect views: service worker**
(DevTools console for the worker), then:

```js
await chrome.declarativeNetRequest.getEnabledRulesets()
// expected: ["ads_static", "trackers_static"] when protection+categories are on

await chrome.declarativeNetRequest.getAvailableStaticRuleCount()
// number of static rules still available globally

chrome.runtime.getManifest().declarative_net_request
// rule_resources with paths rules/ads.json, rules/trackers.json
```

Also check the service-worker console for errors on load (invalid static
rules are reported there for unpacked installs).

## 3. Is protection actually on?

In the same console:

```js
const s = await chrome.storage.local.get(null);
console.log(s["clearbrowse:v1:settings"]); // value.protectionEnabled / adsEnabled / trackersEnabled
```

Expected defaults: all `true`, theme `system`. If `protectionEnabled` is
`false`, both static rulesets are intentionally disabled by the rule manager.

## 4. Deterministic blocked-request test (recommended)

Create `dnr-test.html` anywhere and open it in Edge:

```html
<img src="https://amazon-adsystem.com/clearbrowse-test.gif">
<img src="https://doubleclick.net/clearbrowse-test.gif">
<script src="https://amazon-adsystem.com/clearbrowse-test.js"></script>
```

Then DevTools → Network, reload. Interpretation:

- `amazon-adsystem.com` (has a `requestDomains` rule in the current
  baseline): request shows **blocked** (zero size / `(blocked:other)`).
  If this loads instead → ruleset registration/enablement problem (step 2).
- `doubleclick.net` (no domain rule in the capped baseline; its EasyList
  rules are path-based and currently capped out): request loads.
  That is a **coverage gap**, not a registration failure.

Toggle protection off in the popup and reload: both should load. That
confirms the toggle path end-to-end.

## 5. Exact matched-rule evidence (unpacked only)

`onRuleMatchedDebug`/`getMatchedRules` require the
`declarativeNetRequestFeedback` permission and only work for unpacked
installs. For a one-off dev session you may temporarily add that permission
and rebuild, then in the service-worker console:

```js
chrome.declarativeNetRequest.onRuleMatchedDebug.addListener(i =>
  console.log("matched", i.request.url, "rule", i.rule.ruleId, "ruleset", i.rule.rulesetId));
```

Do not ship the feedback permission in production builds (see
`docs/PERMISSIONS.md` — production statistics are intentionally unavailable).
