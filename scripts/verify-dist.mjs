import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const manifestPath = join(dist, "manifest.json");
if (!existsSync(manifestPath)) fail("dist/manifest.json missing — run the asset copy step");

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
if (manifest.manifest_version !== 3) fail("manifest_version must be 3");
if (typeof manifest.description !== "string" || manifest.description.length > 132) {
  fail("manifest description must be a string of 132 characters or fewer");
}

// Manifest version must match package.json (single source of truth for releases).
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
if (manifest.version !== pkg.version) {
  fail(`manifest version ${manifest.version} does not match package.json version ${pkg.version}`);
}

const gecko = manifest.browser_specific_settings?.gecko;
const isFirefox = Boolean(gecko);
const isFirefoxBuild = isFirefox || process.env.CLEARBROWSE_BROWSER_TARGET === "firefox";
if (isFirefox) {
  if (gecko.id !== "clearbrowse@aprydatko") {
    fail('Firefox manifest must use the stable Gecko ID "clearbrowse@aprydatko"');
  }
  if (JSON.stringify(gecko.data_collection_permissions?.required) !== JSON.stringify(["none"])) {
    fail('Firefox manifest must declare data_collection_permissions.required as ["none"]');
  }
  if ((manifest.permissions ?? []).includes("declarativeNetRequestFeedback")) {
    fail("Firefox manifest must not request unsupported declarativeNetRequestFeedback");
  }
}

const required = [
  manifest.background?.service_worker,
  ...(manifest.background?.scripts ?? []),
  manifest.action?.default_popup,
  manifest.options_page,
  ...(manifest.content_scripts ?? []).flatMap((c) => c.js ?? []),
  ...Object.values(manifest.icons ?? {}),
  ...(manifest.declarative_net_request?.rule_resources ?? []).map((r) => r.path),
].filter(Boolean);

const missing = required.filter((p) => !existsSync(join(dist, p)));
if (missing.length) fail(`missing files referenced by manifest: ${missing.join(", ")}`);

const backgroundFile = manifest.background?.service_worker ?? manifest.background?.scripts?.[0];
const backgroundSource = backgroundFile ? readFileSync(join(dist, backgroundFile), "utf8") : "";
if (isFirefoxBuild && backgroundSource.includes("onRuleMatchedDebug")) {
  fail("Firefox background bundle contains unsupported onRuleMatchedDebug code");
}
if (!isFirefoxBuild && !backgroundSource.includes("onRuleMatchedDebug")) {
  fail("Chrome/Edge background bundle is missing unpacked-build debug statistics");
}

const VALID_DNR_RESOURCE_TYPES = new Set([
  "main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object",
  "xmlhttprequest", "ping", "csp_report", "media", "websocket", "webtransport", "webbundle", "other",
]);

let totalStaticRules = 0;
let totalRegexRules = 0;
for (const ruleset of manifest.declarative_net_request?.rule_resources ?? []) {
  const rules = JSON.parse(readFileSync(join(dist, ruleset.path), "utf8"));
  if (!Array.isArray(rules)) fail(`${ruleset.path} is not a JSON array`);
  const ids = new Set();
  for (const rule of rules) {
    if (typeof rule.id !== "number" || !Number.isInteger(rule.id) || rule.id < 1 || !rule.action?.type || !rule.condition) {
      fail(`${ruleset.path} contains an invalid rule: ${JSON.stringify(rule)}`);
    }
    if (ids.has(rule.id)) fail(`${ruleset.path} contains duplicate rule id ${rule.id}`);
    ids.add(rule.id);
    // Regression guard (Edge rejects these): only valid DNR ResourceType enum
    // values may appear — never webRequest names like "img"/"subdocument".
    for (const t of [...(rule.condition.resourceTypes ?? []), ...(rule.condition.excludedResourceTypes ?? [])]) {
      if (!VALID_DNR_RESOURCE_TYPES.has(t)) {
        fail(`${ruleset.path} rule ${rule.id} has invalid resourceType "${t}" (not a DNR ResourceType)`);
      }
    }
    if (typeof rule.condition.regexFilter === "string") totalRegexRules++;
  }
  totalStaticRules += rules.length;
  console.log(`${ruleset.path}: ${rules.length} rules`);
}
// Static baseline policy: no regex rules (compiled-size risk, see generator).
if (totalRegexRules > 0) {
  fail(`static rulesets contain ${totalRegexRules} regex rules — baseline policy excludes regex (Edge 2KB compiled limit)`);
}

// Stale-artifact guard: dist/rules and dist/icons must contain exactly the
// files the manifest references (a rebuild starts from a cleaned dist/, but
// a copied-over folder on the user's machine must not resurrect old rules).
const referencedRules = new Set((manifest.declarative_net_request?.rule_resources ?? []).map((r) => r.path.replace("rules/", "")));
const actualRules = readdirSync(join(dist, "rules")).filter((f) => f.endsWith(".json"));
const staleRules = actualRules.filter((f) => !referencedRules.has(f));
if (staleRules.length) fail(`dist/rules contains stale files not referenced by the manifest: ${staleRules.join(", ")}`);
const referencedIcons = new Set(Object.values(manifest.icons ?? {}).map((p) => p.replace("icons/", "")));
const actualIcons = readdirSync(join(dist, "icons"));
const staleIcons = actualIcons.filter((f) => !referencedIcons.has(f));
if (staleIcons.length) fail(`dist/icons contains stale files not referenced by the manifest: ${staleIcons.join(", ")}`);
if (totalStaticRules > 15_000) fail(`static baseline has ${totalStaticRules} rules, over the 15,000 budget (and risks the 30k guaranteed minimum)`);
if (totalRegexRules > 900) fail(`static baseline has ${totalRegexRules} regex rules, over the 900 browser-safe budget`);

// Guard against permission creep: anything beyond the approved set fails the build.
const ALLOWED_PERMISSIONS = new Set(["storage", "declarativeNetRequest", "declarativeNetRequestFeedback", "alarms", "activeTab"]);
const extra = (manifest.permissions ?? []).filter((p) => !ALLOWED_PERMISSIONS.has(p));
if (extra.length) fail(`unapproved permissions in manifest: ${extra.join(", ")}`);

// Regression guard: the manifest KEY is snake_case `declarative_net_request`, but the
// PERMISSION is camelCase `declarativeNetRequest`. Declaring rule_resources without
// that exact permission makes Edge/Chrome reject the extension at install time.
if ((manifest.declarative_net_request?.rule_resources ?? []).length > 0) {
  if (!(manifest.permissions ?? []).includes("declarativeNetRequest")) {
    fail('declarative_net_request.rule_resources declared but "declarativeNetRequest" permission missing (permission name is camelCase, not declarative_net_request)');
  }
}

console.log("dist/ verified: manifest MV3, all referenced files present.");

function fail(message) {
  console.error(`verify-dist: ${message}`);
  process.exit(1);
}
