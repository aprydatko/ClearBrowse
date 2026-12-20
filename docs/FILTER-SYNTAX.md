# ClearBrowse filter syntax support

ClearBrowse converts a **subset** of AdBlock-style filter syntax (as used by
EasyList and EasyPrivacy) into Manifest V3 Declarative Net Request rules.
It does **not** claim full Adblock Plus or uBlock Origin compatibility.
Anything not listed as supported is skipped and counted in conversion
reports (`docs/baseline-report.json` for the bundled baseline; the filter
manager UI in a later phase).

## Supported

### Network rules

| Syntax | Conversion |
|---|---|
| `\|\|example.com^` | `requestDomains: ["example.com"]` block rule |
| `\|\|example.com/path`, `\|https://…`, patterns with `*` and `^` separators | `urlFilter` block rule |
| `/regex/` whole-pattern regexes | `regexFilter` rule, if RE2-compatible (no lookahead/backreferences/atomic groups) and ≤ 2 KB |
| `@@…` exceptions | `allow` rules at priority 900 (`$important` exceptions: 950) |
| `@@…$document` exceptions | `allowAllRequests` (needed to un-block a main-frame navigation) |
| `$script`, `$image`, `$stylesheet`, `$font`, `$media`, `$subdocument`, `$document`, `$xmlhttprequest`, `$ping`, `$websocket`, `$other`, `$object` | `resourceTypes` |
| `$~image` etc. | `excludedResourceTypes` |
| `$third-party` / `$~third-party` | `domainType: "thirdParty" / "firstParty"` |
| `$domain=a.com\|~b.com` | `initiatorDomains` / `excludedInitiatorDomains` |
| `$important` (blocks) | priority 10 instead of 1 |

Rule-ID ranges are partitioned (whitelist 1–9999, dynamic ads 100000+,
dynamic trackers 200000+) so categories can be replaced atomically.

### Cosmetic rules

- `domain##selector` and generic `##selector` are collected for the content
  script (Phase 5).
- `domain#@#selector` exceptions are collected and honoured.

## Unsupported (skipped and counted)

- Scriptlets and JS hiding: `##+js(...)`, `#$#…`, `#?#…` — ClearBrowse never
  executes JavaScript from a filter list.
- `$redirect`, `$redirect-rule`, `$csp`, `$permissions`, `$popup`,
  `$elemhide`, `$generichide`, `$jsinject`, `$inline-script`, `$replace`,
  `$match-case`, `$badfilter`, and any other unrecognised option: the whole
  rule is skipped (options are never partially applied).
- Regexes needing lookahead/lookbehind, backreferences, atomic groups, or
  `\K`, and regexes over the 2 KB compile limit.
- Patterns containing backslash escapes (outside regex form), empty patterns,
  and patterns over the URL-filter length limit (counted as *invalid* group
  in reports only when malformed, otherwise unsupported).
- Header/`!` comment lines other than metadata are ignored.

## Prioritisation and budgets

Phase 2.1 uses deterministic **rank-reserved allocation** per list/category.
The non-regex budget is split into reserved buckets — exceptions 8%,
rank-0 domain-anchored 44%, rank-1 anchored/path 32%, rank-2 path 13%,
rank-3 broad 3% — regex rules are reserved count-wise under their own cap,
and leftover slots from under-filled buckets are redistributed
(rank-0 → rank-1 → rank-2 → exceptions → rank-3). Within a bucket, rules
mentioning a watchlist domain (e.g. `doubleclick.net`) are considered first,
but only if a valid converted source rule mentioning it exists. Final output
order remains rank-then-source-order, so identical inputs produce identical
rules files and hashes.

Caps: static baseline ≤ 15,000 rules total (ads 9,000 / trackers 6,000),
dynamic ads ≤ 19,000, dynamic trackers ≤ 9,000, regex ≤ 900 across all
rulesets (browser limit is 1,000). Counts beyond the caps are reported as
capped-out, per bucket, in conversion reports.

The static baseline currently contains **no regex rules**: Edge/Chrome reject
regexes whose compiled form exceeds ~2 KB, source length does not predict
compiled size (e.g. `.{100,}`, long alternations), and the offline generator
cannot query the browser — so baseline regexes are excluded (26 rules) and
their slots flow to rank-0 rules. The converter still supports regexes for
the runtime dynamic path, gated by a conservative complexity estimate plus
the browser's own `isRegexSupported` check.

## Priority ladder (higher wins)

whitelist allow **1000** > `$important` exception **950** > exception **900**
> `$important` block **10** > block **1**.
