# GitHub release preparation report

**Prepared:** 2026-12-20  
**Target:** ClearBrowse v1.0.0  
**Verdict:** **PASS WITH LIMITATIONS**

Release assets, release notes, and GitHub presentation are prepared locally.
Nothing was committed, tagged, pushed, published, or submitted to a browser
store.

## Repository presentation

- Added the native GitHub Sponsor Button configuration at
  [`.github/FUNDING.yml`](../.github/FUNDING.yml), using `aprydatko` from the
  existing Ko-fi profile URL. The README support link uses the existing Ko-fi
  donation URL.
- Updated the README with an accurate browser matrix, local testing
  instructions, features, privacy/security information, known limitations,
  release discovery, support, and license details.
- Added License and open-issues badges. The latest-release badge was omitted:
  GitHub currently has no published latest release (the latest-release API
  returns 404), and a broken or fabricated version badge would be misleading.
  The README links to the Releases page instead.
- No screenshots were present; only extension icons were found, so no
  screenshot section was added.
- At the time this report was prepared (2026-12-20), no public Chrome Web
  Store, Edge Add-ons, or AMO listing URLs had been found. The README then
  marked the listings as unpublished rather than linking to unverified pages.

## Build and package audit

The official target commands were used:

- `npm run package:chrome`
- `npm run package:edge`
- `npm run package:firefox`

Each command builds and verifies the target before packaging. The
`CLEARBROWSE_PACKAGE_OUTPUT_DIR=release-assets/v1.0.0` option was added to the
existing packager so these archives could be created in a separate directory
without replacing the existing root ZIPs. The option refuses to overwrite an
existing asset.

| Browser | Local archive | SHA-256 | Manifest verification |
|---|---|---|---|
| Chrome | `release-assets/v1.0.0/clearbrowse-chrome-v1.0.0.zip` | `509c47b162c99bb7d6c9c28c4db39f1f1454fa241ee585314d49c74f8e8d114b` | MV3, version `1.0.0`, Chrome service worker |
| Edge | `release-assets/v1.0.0/clearbrowse-edge-v1.0.0.zip` | `d26c32bb2f00c69718ad6cc6d1f0e35295f0c4692da7e6993c2e1f4575c35b06` | MV3, version `1.0.0`, Edge-targeted description and Chromium service worker |
| Firefox | `release-assets/v1.0.0/clearbrowse-firefox-v1.0.0.zip` | `97e9e8155c75cbc318e6b5141ded2e526e8a555609b3b3a4412248dd8efa4b31` | MV3, version `1.0.0`, Gecko ID `clearbrowse@aprydatko`, `required: ["none"]`, Firefox background scripts, no unsupported DNR debug listener |

All archives contain 25 entries, including the manifest, static rules, license,
and third-party notices. ZIP integrity checks passed. Checks excluded
development/source files, tests, scripts, docs, environment files, and common
credential patterns. SHA-256 values are recorded in
[`docs/releases/v1.0.0-SHA256SUMS.txt`](releases/v1.0.0-SHA256SUMS.txt).

### Package comparison

The pre-existing browser-specific ZIPs in the repository root were left
unchanged. Their expanded file contents match the newly generated browser
archives. The ZIP-level hashes differ because the archives were regenerated
with different packaging metadata/timestamps. No local artifact was identified
as an authoritative record of a package actually submitted to a store, so
comparison against submitted packages cannot be confirmed.

## Checks and results

| Check | Result |
|---|---|
| TypeScript typecheck | Passed |
| Automated tests | Passed: 17 files, 139 tests |
| Baseline rule audit | Passed: 0 invalid rules; 6 existing watchlist-coverage warnings |
| Baseline provenance | Passed: ads and trackers match their recorded hashes |
| Chrome, Edge, Firefox builds | Passed; each target passed `verify-dist` |
| ZIP integrity | Passed for all three archives |
| Manifest/version/browser-target checks | Passed |
| Archive development-file and credential-pattern scan | Passed |
| SHA-256 verification | Passed with `sha256sum -c` |
| Package no-overwrite guard | Passed; confirmed pre-existing root archive remained unchanged |
| README/release-note local links and whitespace | Passed |
| Funding configuration | Verified as `ko_fi: aprydatko` |

The six baseline warnings are existing filter-list watchlist coverage gaps,
not invalid rules. Firefox still has the documented AMO warning for the
EasyPrivacy rule that blocks `/coinhive.min.js`; see
[`FIREFOX_AMO_VALIDATION_REPORT.md`](FIREFOX_AMO_VALIDATION_REPORT.md).

## Release description

The prepared release description is
[`docs/releases/v1.0.0.md`](releases/v1.0.0.md). It covers the product,
browser packages, privacy approach, installation guidance, known limitations,
and checksum file.

## Remaining manual actions

1. Review the generated release assets and create the GitHub Release with
   title **ClearBrowse v1.0.0**. Attach the three ZIPs and the SHA-256 file;
   publishing remains the repository owner's action.
2. Before store submission, complete real-browser smoke tests, especially the
   Firefox checks and AMO warning review. See the Firefox validation report.
3. Submit each browser package to its store. Add store links to the README only
   after the listings are public.
4. Confirm the GitHub Pages privacy-policy URL is publicly available before
   providing it to browser stores. No policy-site deployment was performed as
   part of this release preparation.

The generated ZIPs are local ignored artifacts. The release notes, checksums,
and this report are repository documentation; no release action was taken.
