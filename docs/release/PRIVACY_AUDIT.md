# ClearBrowse privacy audit

**Audit date:** 2026-12-20  
**Project version:** 1.0.0  
**Scope:** Tracked extension source, manifests, build/runtime network paths,
storage layer, UI integrations, and existing privacy documentation.

## Existing privacy documents

Before this audit, the repository contained
[`docs/PRIVACY-POLICY.md`](../PRIVACY-POLICY.md). No root `PRIVACY.md`,
`PRIVACY_POLICY.md`, `privacy-policy.html`, or `docs/privacy-policy/` directory
was present. The Markdown policy was checked against the implementation and
used as the basis for the HTML policy.

## Findings

### Information handled on the device

- `chrome.storage.local` stores preferences (protection and filter toggles,
  theme), user-entered whitelisted hostnames, converted dynamic rules,
  cosmetic selectors, filter-list metadata (validators, dates, expiry,
  counts and errors). The storage wrapper uses versioned envelopes and
  sanitizes values.
- Raw filter-list response text is parsed in memory during an update; it is
  not persisted in extension storage.
- The popup reads the current active tab URL to derive and display its
  hostname. The content script reads the current page hostname to choose
  cosmetic selectors and communicates with the extension locally. A
  hostname is persisted as a whitelist entry only after the user chooses
  that action.
- Unpacked Chrome and Edge builds can process matched-rule debug events and
  store aggregate blocked counts, per-host counts (up to 500 hosts), and
  daily counts (up to 90 days). These statistics remain in local extension
  storage. Firefox does not implement the event; Firefox builds exclude the
  listener. Packaged store builds do not record these request statistics.
- Filter text is parsed into supported rules; filter-list scriptlets or
  arbitrary downloaded JavaScript are not executed.

### Information transmitted outside the browser

- The only extension runtime fetch target found is `easylist.to`, for the
  public EasyList and EasyPrivacy texts over HTTPS. Checks run from the
  background service worker on an hourly alarm; a download occurs when a
  list is due or when the user requests an update. Conditional requests may
  include that list's ETag or Last-Modified value.
- The extension does not append page URLs, browsing history, settings,
  whitelist entries, or statistics to list requests. The list service and
  network providers can still observe the IP address and ordinary
  connection/request metadata inherent in network traffic.
- Ko-fi appears only as a user-clicked link in the popup and settings page.
  The extension does not embed Ko-fi scripts or contact Ko-fi in the
  background. If a user follows the link, Ko-fi receives the resulting
  browser request and handles that visit under its own policies.
- No analytics, telemetry, crash-reporting, account, synchronization, or
  publisher-operated collection endpoint was found in the extension source.
- `scripts/generate-baseline.mjs` also downloads upstream lists if a
  maintainer explicitly runs the build-time baseline-generation command.
  This is a development/release tool, not an extension runtime request.

### Permissions and scope

The base Chrome/Edge manifest requests:

- `storage` for local extension data.
- `declarativeNetRequest` for static and dynamic blocking rules.
- `declarativeNetRequestFeedback` for unpacked Chrome/Edge development
  statistics; Firefox output omits it.
- `alarms` for periodic filter expiry checks.
- `activeTab` so the popup can read the active tab URL transiently.
- HTTP and HTTPS host access. The content script is declared for HTTP/HTTPS
  pages to apply cosmetic selectors, and the extension fetches the public
  filter lists from `easylist.to`.

The extension does not request `webRequest`, history, cookies, or account
permissions.

### External site

The static website created for this release contains no JavaScript, analytics,
tracking pixels, external fonts, or third-party embedded resources. Its
outbound links navigate only when the visitor activates them. Once deployed,
GitHub Pages will serve the site and may process ordinary visitor request and
security metadata under GitHub's privacy notice.

### Retention and deletion

- Extension local storage remains until the user clears extension data or
  uninstalls the extension.
- Filter data and metadata are replaced after successful updates; a failed
  update keeps the prior working rules.
- In supported unpacked Chrome/Edge builds, daily statistics retain at most
  90 days and per-host counts are capped at 500 hostnames. The Settings reset
  action clears statistics.
- No extension data is sent to the publisher for retention.

### Credentials and publication exposure

The repository is public. A scan of tracked paths found no environment,
private-key, credential, or likely token files/values. The publisher name and
contact email in the existing policy are intentional public contact details.
GitHub Pages configured with the `docs/` folder will serve all files under
that folder, including its Markdown and JSON documentation; the reviewed
documents contain no credentials.

## Sources reviewed

- [`manifest.json`](../../manifest.json)
- [`src/shared/constants.ts`](../../src/shared/constants.ts)
- [`src/filters/filter-manager.ts`](../../src/filters/filter-manager.ts)
- [`src/storage/storage.ts`](../../src/storage/storage.ts)
- [`src/content/cosmetic-filter.ts`](../../src/content/cosmetic-filter.ts)
- [`src/popup/popup.ts`](../../src/popup/popup.ts)
- [`src/background/statistics.ts`](../../src/background/statistics.ts)
- [`src/background/service-worker.ts`](../../src/background/service-worker.ts)
- [`docs/PERMISSIONS.md`](../PERMISSIONS.md)
- [`docs/PRIVACY-POLICY.md`](../PRIVACY-POLICY.md)
- [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md)
