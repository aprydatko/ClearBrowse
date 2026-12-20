# ClearBrowse

A lightweight Manifest V3 ad and tracker blocker for Chrome and Microsoft Edge.

- No analytics or browsing-history collection. ClearBrowse fetches public filter
  lists from easylist.to; clicking the optional Ko-fi button opens Ko-fi.
- Settings, whitelist, filter data, and supported unpacked Chrome/Edge
  statistics are stored locally (`chrome.storage.local`) only.
- TypeScript + Vite, zero runtime dependencies, Declarative Net Request API.

## Features

- **Network blocking** — 15,000 bundled static rules (9,000 ads / 6,000 trackers,
  rank-reserved allocation, reproducible generator with provenance report), plus
  dynamically downloaded EasyList/EasyPrivacy rules (up to 19k ads / 9k trackers)
  refreshed hourly by expiry with ETag revalidation. Failed updates always keep
  the previously working rules.
- **Cosmetic filtering** — per-site ad-placeholder hiding from list cosmetic
  rules (scriptlets are never executed), exceptions honored, reacts live to
  toggles and whitelisting.
- **Popup** — protection/ads/trackers toggles, current-site status, whitelist
  add/remove (subdomain-aware, priority-1000 allow rules applied immediately),
  blocked-today counters, light/dark/system themes.
- **Settings page** — protection & cosmetic toggles, theme, whitelist manager,
  persistent statistics (all-time totals, per-site top list, 90-day history,
  two-step reset), filter subscription status with manual update, diagnostics,
  and an optional Ko-fi support link in the settings page and popup.
- **Honest statistics** — unpacked Chrome/Edge builds expose matched-rule
  events, so exact counts are recorded only there. Firefox does not implement
  that event, and packaged builds show an explicit "unavailable" notice instead
  of estimates. No `webRequest` permission is used anywhere.

The MIT license covers ClearBrowse-authored code. Generated filter rules are
derived from EasyList/EasyPrivacy and retain their upstream licensing; see
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

Supported/unsupported filter syntax is documented in
[`docs/FILTER-SYNTAX.md`](docs/FILTER-SYNTAX.md) — ClearBrowse deliberately does
**not** claim full Adblock Plus/uBlock Origin compatibility (no scriptlets,
no `$redirect`/`$csp`/`$popup`, no static-baseline regex rules).

Video platforms: built-in cosmetic rules hide common visible YouTube ad
placements, while EasyList and EasyPrivacy block matching ad/tracker requests
on supported platforms. Streaming services may serve ads from the same
first-party video endpoints, so request filters can fail or interrupt playback;
complete blocking is not guaranteed. Creator-read sponsorships inside videos
require separate timestamp data, which ClearBrowse does not currently fetch.

## Install (unpacked, for testing)

1. Run `npm run build` (or unzip `clearbrowse-v1.0.0.zip`).
2. Copy the resulting **`dist/` directory** somewhere stable (into a fresh empty
   folder — don't merge over an older copy).
3. Open `edge://extensions` (or `chrome://extensions`), enable **Developer mode**.
4. **Load unpacked** → select the `dist/` folder.
5. Pin ClearBrowse and click its icon: toggles take effect immediately.
   For statistics and "Update filter lists now" to populate, browse a few pages
   and/or use the Settings page update button (unpacked build).

## Browser builds and releases

Chrome and Edge use the same Manifest V3 codebase; Firefox gets its required
background-script manifest, stable Gecko ID, no-data-collection declaration,
and a background bundle without the unsupported DNR debug listener. Build
outputs are created in `dist/` and are overwritten by the next target build.

```bash
npm run build:chrome
npm run build:edge
npm run build:firefox

npm run package:chrome   # clearbrowse-chrome-v1.0.0.zip
npm run package:edge     # clearbrowse-edge-v1.0.0.zip
npm run package:firefox  # clearbrowse-firefox-v1.0.0.zip
```

Firefox's DNR behavior and the generated Firefox package still need a manual
smoke test in Firefox before AMO submission. Chrome and Edge should also be
tested unpacked in their respective browsers before store upload. The package
commands produce store upload ZIPs; they do not publish or upload them.

Before making the repository public or submitting to a store:

- Verify the publisher contact and effective date in
  [`docs/PRIVACY-POLICY.md`](docs/PRIVACY-POLICY.md), and host that policy at a
  public HTTPS URL for store submissions.
- Replace placeholder branding and create store screenshots/promotional
  assets; complete the store privacy/data-use declarations.
- Run the CI-equivalent checks below and review the final diff before tagging.

## Develop

Requires Node.js 20+.

```bash
npm install
npm run typecheck        # tsc --noEmit
npm test                 # vitest (unit + integration over real list samples & generated files)
npm run build            # clean production build into dist/ (verified; fails on rule/permission/version drift)
npm run package          # build + clearbrowse-v<version>.zip
npm run build:chrome     # Chrome store manifest
npm run build:edge       # Edge store manifest
npm run build:firefox    # Firefox background-script manifest
npm run check:baseline   # audit generated rules: validity, ranks, exceptions, watchlist coverage
npm run verify:baseline  # verify bundled lists against provenance report
```

### Baseline regeneration

```bash
npm run generate:baseline   # download lists, convert, atomically rewrite public/rules/
npm run verify:baseline     # rehash public/rules/ against docs/baseline-report.json
```

Regeneration needs network access to easylist.to and never overwrites a working
baseline on failure. Identical inputs + configuration produce identical files.

## Architecture

```
src/
  background/   service-worker, rule-manager (DNR state), statistics (session+persistent)
  popup/        popup UI + pure site-status view model
  options/      settings page + pure stats aggregation
  content/      cosmetic-filter content script
  filters/      filter-parser, filter-converter, cosmetic-index, filter-manager (updater)
  storage/      typed versioned chrome.storage.local layer
  shared/       types, constants, messaging, utils
public/rules/   generated static baseline (committed; provenance in docs/baseline-report.json)
tests/          unit + integration (real EasyList/EasyPrivacy samples, generated JSON audit)
scripts/        baseline generator, dist verifier, packaging
docs/           FILTER-SYNTAX, PERMISSIONS, PRIVACY-POLICY, EDGE-CHECKLIST, DEBUGGING-EDGE
```

## Documentation

- [`docs/FILTER-SYNTAX.md`](docs/FILTER-SYNTAX.md) — supported/unsupported syntax, allocation, lists
- [`docs/PERMISSIONS.md`](docs/PERMISSIONS.md) — every permission justified
- [`docs/PRIVACY-POLICY.md`](docs/PRIVACY-POLICY.md) — privacy policy
- [`docs/privacy-policy.html`](docs/privacy-policy.html) — static privacy policy page for GitHub Pages
- [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) — upstream filter-list terms
- [`docs/EDGE-CHECKLIST.md`](docs/EDGE-CHECKLIST.md) — Microsoft Edge publication checklist
- [`docs/DEBUGGING-EDGE.md`](docs/DEBUGGING-EDGE.md) — manual Edge diagnostics (DNR + statistics)
- [`docs/FIREFOX_AMO_COMPATIBILITY.md`](docs/FIREFOX_AMO_COMPATIBILITY.md) — Firefox-specific manifest, API, and filter-warning decisions
- [`docs/FIREFOX_AMO_VALIDATION_REPORT.md`](docs/FIREFOX_AMO_VALIDATION_REPORT.md) — Firefox package validation results and remaining checks
- [`docs/baseline-report.json`](docs/baseline-report.json) — generated baseline provenance & counts
