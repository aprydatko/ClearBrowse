import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const target = process.argv[2];
if (!["chrome", "edge", "firefox"].includes(target)) {
  console.error(`prepare-browser: expected chrome, edge, or firefox; got "${target ?? ""}"`);
  process.exit(1);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = join(root, "dist", "manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

const descriptions = {
  chrome: "Lightweight ad and tracker blocker for Google Chrome. No analytics; settings and statistics stay on your device.",
  edge: "Lightweight ad and tracker blocker for Microsoft Edge. No analytics; settings and statistics stay on your device.",
  firefox: "Lightweight ad and tracker blocker for Firefox. No analytics; settings and statistics stay on your device.",
};
manifest.description = descriptions[target];

if (target === "firefox") {
  const serviceWorker = manifest.background?.service_worker;
  if (typeof serviceWorker !== "string") {
    console.error("prepare-browser: Chrome service worker entry is missing");
    process.exit(1);
  }
  manifest.background = { scripts: [serviceWorker] };
  delete manifest.minimum_chrome_version;
  manifest.permissions = manifest.permissions.filter((permission) => permission !== "declarativeNetRequestFeedback");
  manifest.browser_specific_settings = {
    ...(manifest.browser_specific_settings ?? {}),
    gecko: {
      ...(manifest.browser_specific_settings?.gecko ?? {}),
      id: "clearbrowse@aprydatko",
      data_collection_permissions: { required: ["none"] },
    },
  };
}

writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`prepared ${target} manifest`);
