# Microsoft Edge Add-ons Publication Checklist

Pre-submission verification for ClearBrowse. Items are checked against the
current build unless marked TODO. This is a pre-submission snapshot; ClearBrowse
is now [published in Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/clearbrowse/eojimbjbfaccmgceebfmakbcafbfkhhm).
Regenerate artifacts first:

```bash
npm run typecheck && npm test && npm run check:baseline
npm run verify:baseline && npm run build && npm run package
```

## Package identity
- [x] `manifest.json` at `1.0.0`, `manifest_version: 3`, matches `package.json` (build-enforced)
- [x] Name "ClearBrowse", concise description, icons 16/32/48/128 present
- [x] `minimum_chrome_version: 121`
- [ ] **TODO** Final branding icons (current set is a generated placeholder)
- [ ] **TODO** Store listing assets: screenshots (popup + options, light/dark), promotional tile

## Permissions & review readiness
- [x] Minimal permission set, each justified in `docs/PERMISSIONS.md`
- [x] `declarativeNetRequestFeedback` justified: enables unpacked-only
      `onRuleMatchedDebug` statistics; inert in packaged builds (no data use)
- [x] No remote code: CSP `script-src 'self'`; no `eval`, no remote scripts
- [x] No analytics/trackers in the extension itself; ClearBrowse fetches public
      filter lists from easylist.to. The optional Ko-fi link opens only on user
      click; both disclosures are in the privacy policy.
- [x] Host permissions explained by the cosmetic-filtering content script
- [ ] **Decision before submission:** keep or drop `declarativeNetRequestFeedback`
      for the store build (dropping it disables unpacked session statistics;
      keeping it is commonly accepted by reviewers — document in the
      submission notes either way)

## Functional verification (Edge, unpacked)
- [x] Loads without errors; both static rulesets enabled (9,000 + 6,000 rules)
- [x] Ads/trackers visibly blocked on test sites; disabling protection restores pages
- [x] Whitelist add/remove applies immediately; subdomain behavior as documented
- [x] Cosmetic filtering hides placeholders; toggles apply live
- [x] "Update filter lists now" applies dynamic rules; offline failure preserves rules
- [x] Statistics increment in unpacked build; reset works; popup/settings agree
- [x] Light/dark/system themes; keyboard navigation through popup and options

## Privacy & store declarations
- [x] Privacy policy (`docs/PRIVACY-POLICY.md`) includes publisher contact and date
- [x] Data practices: no analytics or transmission of page/user data; settings,
      whitelist and supported statistics stay local. Filter-list requests may
      expose ordinary network metadata; Ko-fi opens only on user click.
- [ ] **TODO** Complete Edge Partner Center privacy/data-use questionnaire
      consistently with the policy (filter-list downloads and user-clicked Ko-fi link)
- [ ] **TODO** Support URL / contact email in the listing

## Build reproducibility
- [x] `npm run build` starts from a clean `dist/`; verifier fails on stale files,
      invalid resource types, regex rules in static rulesets, >15,000 static rules,
      >900 regex rules, version mismatch, or unapproved permissions
- [x] Baseline provenance in `docs/baseline-report.json`; `npm run verify:baseline`
      rehashes shipped rules files
- [x] ZIP from `npm run package` contains manifest at archive root

## Submission notes draft
- MV3 ad blocker using Declarative Net Request (static baseline + dynamic
  runtime rules). No analytics or transmission of page/user data; unpacked
  Chrome/Edge statistics are local. Public EasyList/EasyPrivacy downloads may
  expose ordinary network metadata such as IP address.
  `declarativeNetRequestFeedback` is used solely for unpacked-build session
  statistics; Ko-fi opens only after a user click.
