/**
 * Filter-list parser: turns raw EasyList/EasyPrivacy lines into a typed
 * intermediate representation (IR). Pure functions, no chrome.* access, so the
 * whole parser is unit-testable in Node.
 *
 * Line kinds:
 *  - header/comment lines starting with "!" (metadata such as Title/Version/Expires)
 *  - cosmetic rules: `domain##selector`, `domain#@#selector`, `#?#...` (unsupported JS-ish hiding)
 *  - network rules: patterns with optional `$options`, optionally negated with `@@`
 *  - everything else is reported, never silently swallowed.
 *
 * This intentionally implements only the subset of AdBlock syntax documented in
 * docs/FILTER-SYNTAX.md. ClearBrowse does NOT claim full Adblock Plus/uBlock compatibility.
 */

export interface CosmeticRuleIR {
  kind: "cosmetic";
  /** Empty string means generic (applies to every site). */
  domain: string;
  selector: string;
  exception: boolean;
  raw: string;
}

export interface NetworkRuleIR {
  kind: "network";
  raw: string;
  /** True for `@@` exception rules. */
  exception: boolean;
  /** Pattern text without `$options` and without the leading `@@`. */
  pattern: string;
  /** Inner regex when the whole pattern is ABP regex form `/.../`, else null. */
  regex: string | null;
  options: NetworkOptions;
  /** Raw option tokens we do not understand, kept for reporting. */
  unknownOptions: string[];
}

export interface NetworkOptions {
  important: boolean;
  /** null = unspecified, true = $third-party, false = $~third-party. */
  thirdParty: boolean | null;
  /** Positive $domain= entries. */
  domains: string[];
  /** Negated $~domain entries. */
  excludedDomains: string[];
  resourceTypes: string[];
  excludedResourceTypes: string[];
}

export type ParsedLine =
  | { kind: "empty" }
  | { kind: "comment" }
  | { kind: "header"; key: string; value: string }
  | CosmeticRuleIR
  | NetworkRuleIR
  | { kind: "unsupported"; reason: string; raw: string };

export interface ListMetadata {
  title: string | null;
  version: string | null;
  homepage: string | null;
  /** From `! Expires: N days|hours|minutes`, in milliseconds. */
  expiresMs: number | null;
}

/**
 * ABP option → Declarative Net Request ResourceType enum value.
 * These are the DNR values ("image", "sub_frame"), NOT the webRequest names
 * ("img", "subdocument") — using webRequest names emits rules Edge rejects.
 * Options with no DNR equivalent (e.g. $prefetch) are intentionally absent
 * here so they are reported as unsupported instead of converted to garbage.
 */
const RESOURCE_OPTION_MAP: Record<string, string> = {
  script: "script",
  image: "image",
  stylesheet: "stylesheet",
  font: "font",
  media: "media",
  subdocument: "sub_frame",
  document: "main_frame",
  xmlhttprequest: "xmlhttprequest",
  ping: "ping",
  websocket: "websocket",
  other: "other",
  object: "object",
  csp_report: "csp_report",
};

/** The complete valid DNR ResourceType set (per @types/chrome declarativeNetRequest). */
export const VALID_DNR_RESOURCE_TYPES: ReadonlySet<string> = new Set([
  "main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object",
  "xmlhttprequest", "ping", "csp_report", "media", "websocket", "webbundle", "other",
]);

/** Options ClearBrowse deliberately does not convert. Each occurrence is counted
 *  as unsupported in conversion reports, never silently dropped. */
const KNOWN_UNSUPPORTED_OPTIONS = new Set([
  "redirect", "redirect-rule", "csp", "permissions", "popup", "doc",
  "elemhide", "generichide", "jsinject", "inline-script", "replace",
  "match-case", "network", "badfilter", "lws", "domain-tld", "specifichide",
  "genericblock", "rate-min", "keep-important",
]);

export function emptyNetworkOptions(): NetworkOptions {
  return {
    important: false,
    thirdParty: null,
    domains: [],
    excludedDomains: [],
    resourceTypes: [],
    excludedResourceTypes: [],
  };
}

function parseOptions(optionText: string, options: NetworkOptions, unknown: string[]): void {
  for (const rawToken of optionText.split(",")) {
    const token = rawToken.trim().toLowerCase();
    if (!token) continue;
    if (token === "important") {
      options.important = true;
    } else if (token === "third-party") {
      options.thirdParty = true;
    } else if (token === "~third-party") {
      options.thirdParty = false;
    } else if (token.startsWith("domain=")) {
      for (const entry of token.slice("domain=".length).split("|")) {
        const e = entry.trim();
        if (!e) continue;
        if (e.startsWith("~")) options.excludedDomains.push(e.slice(1));
        else options.domains.push(e);
      }
    } else if (token.startsWith("~")) {
      const name = token.slice(1);
      const mapped = RESOURCE_OPTION_MAP[name];
      if (mapped) options.excludedResourceTypes.push(mapped);
      else unknown.push(token);
    } else if (RESOURCE_OPTION_MAP[token]) {
      options.resourceTypes.push(RESOURCE_OPTION_MAP[token]);
    } else if (KNOWN_UNSUPPORTED_OPTIONS.has(token)) {
      unknown.push(token);
    } else {
      unknown.push(token);
    }
  }
}

function parseExpiresMs(value: string): number | null {
  // Real lists append "(update frequency)" after the interval.
  const m = /^(\d+)\s*(day|hour|minute)s?\b/i.exec(value.trim());
  if (!m) return null;
  const n = Number(m[1]);
  const unit = (m[2] ?? "").toLowerCase();
  const mult = unit === "day" ? 86_400_000 : unit === "hour" ? 3_600_000 : 60_000;
  return n * mult;
}

export function parseHeaderLine(line: string): ParsedLine {
  const text = line.slice(1).trim();
  const colon = text.indexOf(":");
  if (colon > 0) {
    return { kind: "header", key: text.slice(0, colon).trim(), value: text.slice(colon + 1).trim() };
  }
  return { kind: "comment" };
}

export function listMetadata(lines: string[]): ListMetadata {
  const meta: ListMetadata = { title: null, version: null, homepage: null, expiresMs: null };
  for (const line of lines) {
    const parsed = parseHeaderLine(line);
    if (parsed.kind !== "header") continue;
    switch (parsed.key.toLowerCase()) {
      case "title": meta.title = parsed.value; break;
      case "version": meta.version = parsed.value; break;
      case "homepage": meta.homepage = parsed.value; break;
      case "expires": meta.expiresMs = parseExpiresMs(parsed.value); break;
    }
    if (meta.title && meta.version && meta.expiresMs !== null) break;
  }
  return meta;
}

/**
 * Split an ABP regex-form pattern `/regex/` (optionally followed by `$opts`).
 * Returns null when the closing slash is not followed by end-of-pattern or
 * `$options` — such lines (e.g. the plain path `/88/tag.min.js`) are ordinary
 * urlFilter patterns, NOT regexes. Misreading them as regexes would be a
 * serious correctness bug on real lists (thousands of path rules).
 */
function splitRegexPattern(patternBody: string): { regex: string; rest: string } | null {
  if (!patternBody.startsWith("/")) return null;
  for (let i = 1; i < patternBody.length; i++) {
    if (patternBody[i] === "\\") { i++; continue; }
    if (patternBody[i] === "/") {
      const rest = patternBody.slice(i + 1);
      if (rest === "" || rest.startsWith("$")) {
        return { regex: patternBody.slice(1, i), rest };
      }
      return null;
    }
  }
  return null;
}

export function parseLine(rawLine: string): ParsedLine {
  const line = rawLine.trim();
  if (!line) return { kind: "empty" };
  if (line.startsWith("!")) return parseHeaderLine(line);
  if (line.startsWith("[Adblock")) return { kind: "comment" };

  // Scriptlet/JS hiding syntax is checked first: it contains "##" but must
  // never be treated as a plain cosmetic selector (we never execute list JS).
  if (line.includes("+js=") || line.includes("+js(") || /#[\$?]/.test(line)) {
    return { kind: "unsupported", reason: "scriptlet/js cosmetic syntax", raw: line };
  }

  // Cosmetic exception must be checked before plain cosmetic.
  const exceptionIndex = line.indexOf("#@#");
  if (exceptionIndex >= 0) {
    return {
      kind: "cosmetic",
      domain: line.slice(0, exceptionIndex).trim().toLowerCase(),
      selector: line.slice(exceptionIndex + 3).trim(),
      exception: true,
      raw: line,
    };
  }
  const cosmeticIndex = line.indexOf("##");
  if (cosmeticIndex >= 0) {
    return {
      kind: "cosmetic",
      domain: line.slice(0, cosmeticIndex).trim().toLowerCase(),
      selector: line.slice(cosmeticIndex + 2).trim(),
      exception: false,
      raw: line,
    };
  }
  const exception = line.startsWith("@@");
  const body = exception ? line.slice(2) : line;

  // Regex form: /regex/[ $options ]
  const regexSplit = splitRegexPattern(body);
  let pattern = body;
  let regex: string | null = null;
  let optionText = "";
  if (regexSplit) {
    regex = regexSplit.regex;
    if (regexSplit.rest.startsWith("$")) optionText = regexSplit.rest.slice(1);
    pattern = body;
  } else {
    const dollar = body.indexOf("$");
    if (dollar >= 0) {
      pattern = body.slice(0, dollar);
      optionText = body.slice(dollar + 1);
    }
  }

  const options = emptyNetworkOptions();
  const unknownOptions: string[] = [];
  if (optionText) parseOptions(optionText, options, unknownOptions);

  return { kind: "network", raw: line, exception, pattern, regex, options, unknownOptions };
}

export function parseFilterList(text: string): { lines: ParsedLine[]; metadata: ListMetadata } {
  const rawLines = text.split(/\r?\n/);
  return { lines: rawLines.map(parseLine), metadata: listMetadata(rawLines) };
}
