# ClearBrowse Privacy Policy release report

**Prepared:** 2026-12-20  
**Repository:** [`aprydatko/ClearBrowse`](https://github.com/aprydatko/ClearBrowse)  
**Status:** Ready with limitations; GitHub Pages is not enabled or deployed.

## Audit results

The implementation audit is recorded in
[`PRIVACY_AUDIT.md`](PRIVACY_AUDIT.md). In summary:

- Settings, whitelisted hostnames, converted rules and cosmetic selectors
  derived from filter text, and list metadata are stored in
  `chrome.storage.local`. Raw filter responses are processed in memory, not
  persisted.
- The popup reads the active tab URL to derive its hostname. The content
  script reads the page hostname to apply cosmetic selectors. These values
  are processed inside the extension and are not sent to a remote service.
- Unpacked Chrome and Edge builds can store local blocked-request counts,
  per-host counts (up to 500 hosts), and daily totals (up to 90 days).
  Firefox does not implement the debug event; packaged builds do not record
  these statistics.
- Runtime filter-list requests go to EasyList/EasyPrivacy on `easylist.to`
  over HTTPS. They do not include page URLs, browsing history, settings,
  whitelist entries, or statistics. The list server and network providers can
  see the user's IP address and ordinary connection/request metadata.
- Ko-fi is opened only if the user activates the optional support link.
  No analytics, telemetry, crash reporting, account, or synchronization
  endpoint was found.
- The policy site is static, with no scripts, analytics, tracking pixels,
  external fonts, or embedded remote resources.
- The public repository scan found no likely secrets, credentials, private
  keys, or environment files. The existing publisher name and email are
  included intentionally as public contact information.

The audit also notes that choosing `/docs` as the Pages source exposes every
file under `docs/`, including Markdown and JSON documentation. No credentials
were found in those files.

## Files created or modified

Created:

- `docs/index.html` — static GitHub Pages landing page.
- `docs/privacy-policy.html` — store-ready HTML privacy policy.
- `docs/assets/style.css` — local responsive styles.
- `docs/release/PRIVACY_AUDIT.md` — implementation and data-flow findings.
- `docs/release/PRIVACY_POLICY_RELEASE_REPORT.md` — this deployment report.

Modified:

- `docs/PRIVACY-POLICY.md` — synchronized policy details and link to the HTML
  version.
- `docs/PERMISSIONS.md` and `docs/EDGE-CHECKLIST.md` — aligned permission and
  store-submission privacy language with the audit.
- `README.md` — links to the HTML privacy policy.

No extension functionality, GitHub Actions workflow, repository settings, or
deployment configuration was changed.

## Privacy claims verified

- The extension uses local browser storage; it does not sync extension data
  to the publisher.
- The only runtime list fetches use the EasyList/EasyPrivacy URLs. Conditional
  requests may include ETag or Last-Modified validators.
- The extension does not attach user or page data to those requests; normal
  network metadata, including IP address, remains visible to the destination
  and network providers.
- Ko-fi is user-initiated and is not embedded as a script.
- Firefox has no matched-rule debug statistics; supported unpacked Chrome and
  Edge builds store aggregate statistics locally.
- No placeholder contact information remains. The policy uses the existing
  publisher contact: Arthur Prydatko, `artyrpridatko@gmail.com`. Confirm that
  this should remain public before deployment.

## Validation

- `html-validate docs/index.html docs/privacy-policy.html` — passed.
- Internal links, page anchors, and local stylesheet path — passed.
- Production-like browser preview — homepage, policy, and CSS returned HTTP
  200. At 375 px and 1440 px viewport widths, the policy had no horizontal
  overflow.
- The static pages loaded only the local stylesheet; they contain no scripts
  or remote embedded resources.
- The GitHub repository API reports the repository as public, default branch
  `main`, and `has_pages: false`. The Pages API returned 404, so no published
  site was found. The site has not been made public or deployed by this task.

## GitHub Pages setup

The repository already exists at
[`https://github.com/aprydatko/ClearBrowse`](https://github.com/aprydatko/ClearBrowse);
do not create another repository. The local working tree is prepared for
GitHub Pages' branch-based `/docs` source. No custom domain or Actions
deployment workflow is required.

A repository administrator must enable Pages in GitHub:

1. Open the repository and select **Settings → Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Select branch **`main`** and folder **`/docs`**, then save.
4. Wait for the Pages deployment to complete. Confirm GitHub shows the site
   URL and, when available, enable **Enforce HTTPS**.
5. Open the policy URL below and verify it returns the policy page over HTTPS.

No GitHub token or local credential was used. This environment has no
authenticated access to change repository Pages settings; repository admin
permission is required for the setup above.

## Expected URL and outstanding information

Expected project-site homepage:

`https://aprydatko.github.io/ClearBrowse/`

Expected policy URL for Chrome Web Store, AMO, and Edge Add-ons:

`https://aprydatko.github.io/ClearBrowse/privacy-policy.html`

These are expected URLs only. They are **not publicly available until Pages
is enabled and deployment is verified**. No other publisher contact or custom
domain information is missing. Confirm the listed email is still intended for
public display before deployment.
