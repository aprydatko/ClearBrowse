# Firefox AMO validation report

**Validation date:** 2026-12-20  
**Project version:** 1.0.0  
**Scope:** Local validation only; nothing was uploaded or published.

## Results

| Check | Result |
|---|---|
| Clean dependency install (`npm ci`) | Passed. npm reported 3 dependency advisories: 1 moderate and 2 critical. |
| TypeScript (`npm run typecheck`) | Passed. |
| Automated tests (`npm test`) | Passed: 17 files, 139 tests. |
| Baseline audit (`npm run check:baseline`) | Passed with 0 invalid rules; 6 existing coverage warnings. |
| Baseline provenance (`npm run verify:baseline`) | Passed; ads and trackers hashes match. |
| Chrome package | Built and manifest-verified. |
| Edge package | Built and manifest-verified. |
| Firefox package | Built and manifest-verified. |
| Firefox AMO linter | 0 errors, 0 notices, 1 warning. |

Generated packages:

- `clearbrowse-chrome-v1.0.0.zip`
- `clearbrowse-edge-v1.0.0.zip`
- `clearbrowse-firefox-v1.0.0.zip`

## Firefox package checks

The packaged Firefox manifest contains:

- Gecko ID `clearbrowse@aprydatko`
- `data_collection_permissions.required: ["none"]`
- Firefox `background.scripts` entry
- No `declarativeNetRequestFeedback` permission

The packaged Firefox background bundle has no
`declarativeNetRequest.onRuleMatchedDebug` reference. Chrome and Edge retain
their service-worker manifests and debug-statistics listener.

The data declaration reflects that ClearBrowse does not transmit browsing
activity, page URLs, settings, or statistics. It downloads public filter-list
content from EasyList/EasyPrivacy without including user or page data.

## AMO linter finding

addons-linter 10.18.0 reported:

```text
errors:   0
notices:  0
warnings: 1
COINMINER_USAGE_DETECTED — Firefox add-ons are not allowed to run coin miners.
File: rules/trackers.json
```

The warning is triggered by generated tracker rule **5713**, which blocks
requests matching `/coinhive.min.js`. It contains no executable miner code.
The rule comes from EasyPrivacy and remains in the package to preserve
legitimate blocking coverage. The linter warning is intentionally not
suppressed or worked around; see
[`FIREFOX_AMO_COMPATIBILITY.md`](FIREFOX_AMO_COMPATIBILITY.md) for the upstream
context and rationale. AMO review may still require manual clarification.

## Remaining work

- Smoke-test the packaged Firefox extension in a real Firefox version,
  including DNR filtering, updates, popup/settings, and whitelist behavior.
- Confirm the Firefox data-collection declaration and privacy disclosures
  against the final AMO submission form.
- Provide the AMO reviewer with the EasyPrivacy provenance and explanation for
  the coin-miner blocking rule if requested.
- Review the 3 dependency advisories reported by `npm ci` separately before
  release; dependencies were not changed as part of this compatibility work.

This report does not claim that ClearBrowse is fully store-ready.
