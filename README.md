# ClearBrowse

A Manifest V3 browser extension that blocks many ad and tracker requests and
hides common ad placeholders. ClearBrowse is designed to work locally and
does not promise complete ad blocking on every site or streaming service.

[![License](https://img.shields.io/github/license/aprydatko/ClearBrowse)](LICENSE)
[![Open issues](https://img.shields.io/github/issues/aprydatko/ClearBrowse)](https://github.com/aprydatko/ClearBrowse/issues)

## Browser support

| Browser | Build | Availability |
|---|---|---|
| Google Chrome | Manifest V3; minimum version 121 | Release package prepared locally; store listing not published |
| Microsoft Edge | Chromium Manifest V3 build | [Published in Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/clearbrowse/eojimbjbfaccmgceebfmakbcafbfkhhm) |
| Mozilla Firefox | Firefox-specific Manifest V3 build and Gecko ID | [Published in Firefox Add-ons](https://addons.mozilla.org/addon/clearbrowse-ad-tracker-blocker/) (passed Mozilla automated screening) |

Builds are browser-specific. Firefox uses a background-script manifest and
excludes Chrome/Edge's unsupported DNR debug listener. Edge and Firefox have
public store listings; the Chrome Web Store listing is not published.

## Download

Versioned browser packages are distributed through
[GitHub Releases](https://github.com/aprydatko/ClearBrowse/releases). If no
release is listed yet, `v1.0.0` is still being prepared. For normal installation,
use the [Microsoft Edge Add-ons listing](https://microsoftedge.microsoft.com/addons/detail/clearbrowse/eojimbjbfaccmgceebfmakbcafbfkhhm)
or [Firefox Add-ons listing](https://addons.mozilla.org/addon/clearbrowse-ad-tracker-blocker/).
The Chrome Web Store listing is not published.

## Install for local testing

Requires Node.js 20+ and npm. Builds replace the contents of `dist/`, so run
one browser target at a time.

```bash
npm ci
npm run build:chrome   # or build:edge / build:firefox
```

- **Chrome or Edge:** open `chrome://extensions` or `edge://extensions`,
  enable Developer mode, select **Load unpacked**, and choose the generated
  `dist/` directory.
- **Firefox:** open `about:debugging#/runtime/this-firefox`, choose **Load
  Temporary Add-on**, and select `dist/manifest.json`. Temporary add-ons are
  removed when Firefox restarts. This is a developer smoke-test method, not a
  public end-user distribution channel.

The browser-store packages are ZIP archives suitable for their respective
submission workflows. For normal end-user installation, use the
[Microsoft Edge Add-ons listing](https://microsoftedge.microsoft.com/addons/detail/clearbrowse/eojimbjbfaccmgceebfmakbcafbfkhhm)
or [Firefox Add-ons listing](https://addons.mozilla.org/addon/clearbrowse-ad-tracker-blocker/).

## Features

- **Network filtering:** 15,000 bundled static rules derived from EasyList and
  EasyPrivacy, plus supported rules downloaded from those lists (up to 19,000
  ad rules and 9,000 tracker rules). Updates check hourly and retain the last
  working rules if an update fails.
- **Cosmetic filtering:** hides supported ad placeholders; filter-list
  scriptlets are not executed.
- **Site controls:** per-site allowlisting and separate protection, ad,
  tracker, and cosmetic-filter toggles.
- **Settings:** light, dark, and system themes; filter-list update controls;
  and local statistics where the browser build supports them.
- **No analytics:** settings and whitelist entries are stored locally. Exact
  matched-request statistics are available only in unpacked Chrome/Edge
  development builds; packaged builds and Firefox report them as unavailable.

## Known limitations

- ClearBrowse supports a subset of Adblock-style syntax, not full Adblock Plus
  or uBlock Origin compatibility. It does not execute filter-list scriptlets.
  See [filter syntax support](docs/FILTER-SYNTAX.md).
- Ads served from the same first-party endpoints as video can evade request
  filters or interrupt playback. In-video creator sponsorships are not
  automatically detected or skipped.
- Firefox has a documented AMO linter warning for an EasyPrivacy rule that
  blocks a coin-mining script URL; the rule itself is not executable code and
  is retained for filtering coverage. Firefox behavior still needs a manual
  smoke test. See the [Firefox validation report](docs/FIREFOX_AMO_VALIDATION_REPORT.md).
- The Chrome Web Store listing has not been published.

## Privacy and security

ClearBrowse does not send browsing history, page URLs, settings, whitelist
entries, or statistics to a ClearBrowse server. It downloads public filter
lists from `easylist.to`; the list server and network providers can receive
ordinary connection metadata such as an IP address. See the
[Privacy Policy](docs/privacy-policy.html) and
[permission explanations](docs/PERMISSIONS.md).

## Support

If ClearBrowse is useful to you, you can
[support development on Ko-fi](https://ko-fi.com/N4E42CRX2B).

## License

ClearBrowse-authored code is licensed under the [MIT License](LICENSE).
Generated and downloaded EasyList/EasyPrivacy filter data retains its
upstream terms; see [third-party notices](THIRD_PARTY_NOTICES.md).

## Development

```bash
npm ci
npm run typecheck
npm test
npm run check:baseline
npm run verify:baseline
npm run build:chrome
npm run build:edge
npm run build:firefox
```

The browser build commands each generate and verify their target in `dist/`.
The next target build replaces that directory. The corresponding
`npm run package:chrome`, `npm run package:edge`, and `npm run package:firefox`
commands create store-upload ZIPs in the repository root. To package into a
separate destination without overwriting existing archives, set
`CLEARBROWSE_PACKAGE_OUTPUT_DIR` (relative to the repository root).

### Baseline regeneration

```bash
npm run generate:baseline
npm run verify:baseline
```

Regeneration downloads lists from `easylist.to` and never overwrites a working
baseline on failure. Identical inputs and configuration produce identical
generated rules.

## Architecture

```text
src/
  background/   service worker, DNR rule manager, statistics
  popup/        popup UI and site-status view model
  options/      settings UI and statistics aggregation
  content/      cosmetic-filter content script
  filters/      parser, converter, cosmetic index, filter updater
  storage/      typed versioned chrome.storage.local layer
  shared/       types, constants, messaging, utilities
public/rules/   generated static baseline and provenance report
tests/          unit and integration tests
scripts/        baseline generator, distribution verifier, packager
docs/           privacy, permissions, syntax, browser validation
```

## Documentation

- [Filter syntax and support limits](docs/FILTER-SYNTAX.md)
- [Permissions](docs/PERMISSIONS.md)
- [Privacy Policy](docs/privacy-policy.html) and
  [privacy policy source](docs/PRIVACY-POLICY.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)
- [Microsoft Edge publication checklist](docs/EDGE-CHECKLIST.md)
- [Edge debugging guide](docs/DEBUGGING-EDGE.md)
- [Firefox AMO compatibility](docs/FIREFOX_AMO_COMPATIBILITY.md) and
  [validation report](docs/FIREFOX_AMO_VALIDATION_REPORT.md)
- [Generated baseline provenance](docs/baseline-report.json)
- [Prepared v1.0.0 release notes](docs/releases/v1.0.0.md)
- [Release preparation report](docs/GITHUB_RELEASE_PREPARATION_REPORT.md)
- [Baseline provenance](docs/baseline-report.json)
